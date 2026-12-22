import { useState } from 'react';
import { useAccount } from 'wagmi';

import { house, useAction, useBenchmark, useFunds, useMarkets, useNow } from '../chain';
import { ActionStatus, Rows, Sealed } from '../components/ui';
import { formatBps, formatDateTime, formatPrice, formatQuantity, formatUsd, parseQuantity, parseUsd } from '../format';
import { useReveal } from '../reveal';
import { previewOrder } from '../terms';
import { seriesName } from './Market';

export function TradePage({ marketId }: { marketId?: string }) {
  const { address } = useAccount();
  const { data: markets } = useMarkets();
  const { data: rounds } = useBenchmark();
  const { data: funds } = useFunds(address);
  const { get, reveal, busy: revealing } = useReveal();
  const now = useNow();
  const [side, setSide] = useState<'long' | 'short'>('long');
  const [quantityText, setQuantity] = useState('');
  const [collateralText, setCollateral] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const trading = markets?.filter((m) => now < Number(m.expiry)) ?? [];
  const market = trading.find((m) => m.id.toString() === marketId) ?? trading[0];
  const last = rounds?.[rounds.length - 1];
  const quantity = parseQuantity(quantityText);
  const collateral = parseUsd(collateralText);

  const order = useAction(async ({ encrypt, send }) => {
    const { handles, proof } = await encrypt(house.address, [
      { value: side === 'long', type: 'ebool' },
      { value: quantity!, type: 'euint32' },
      { value: collateral!, type: 'euint64' },
    ]);
    await send(house, 'openPosition', [market!.id, last!.price, ...handles, proof]);
  }, () => { setReviewing(false); setQuantity(''); setCollateral(''); });

  if (!markets || !last) return <p className="loading">Reading the market from BNB testnet…</p>;
  if (!market) {
    return (
      <header className="page-head"><h1>No series is trading</h1>
        <p className="lede">Every series has expired. <a href="#/">Open the next one from the market page</a>.</p></header>
    );
  }

  const terms = market.params;
  const price = BigInt(last.price);
  const preview = quantity ? previewOrder(terms, side, quantity, price, collateral ?? 0n) : undefined;
  const free = get(funds?.free) as bigint | undefined;
  const stale = now - last.at > Number(terms.maxPriceAge);

  const problem =
    !address ? 'Connect a wallet to trade.'
    : stale ? 'The benchmark is too old to trade on. Advance it from the market page first.'
    : !quantity ? 'Enter a whole number of GPU hours.'
    : quantity > BigInt(terms.maxQuantity) ? `The largest position is ${formatQuantity(terms.maxQuantity)} GPU hours.`
    : !collateral ? 'Enter the collateral to allocate.'
    : collateral < preview!.initialMargin ? `This size needs at least ${formatUsd(preview!.initialMargin + 9_999n)} of collateral.`
    : free !== undefined && collateral + preview!.fee > free ? `Collateral and fee exceed your free balance of ${formatUsd(free)}.`
    : undefined;

  const edit = (set: (v: string) => void) => (value: string) => { order.reset(); setReviewing(false); set(value); };

  return (
    <>
      <header className="page-head">
        <h1>Open a position</h1>
        <p className="lede">Direction, size and collateral are encrypted in your browser before they reach the chain.</p>
      </header>
      <div className="split split-even">
        <form className="ticket" onSubmit={(e) => { e.preventDefault(); if (!problem) setReviewing(true); }}>
          <label htmlFor="series">Series</label>
          <select id="series" value={market.id.toString()} onChange={(e) => { location.hash = `#/trade/${e.target.value}`; }}>
            {trading.map((m) => <option key={m.id.toString()} value={m.id.toString()}>H100 {seriesName(m)}, expires {formatDateTime(m.expiry)}</option>)}
          </select>
          <span className="label" id="side-label">Direction</span>
          <div className="segmented segmented-wide" role="group" aria-labelledby="side-label">
            <button type="button" aria-pressed={side === 'long'} onClick={() => { order.reset(); setReviewing(false); setSide('long'); }}>Long<small>Gains if rental prices rise</small></button>
            <button type="button" aria-pressed={side === 'short'} onClick={() => { order.reset(); setReviewing(false); setSide('short'); }}>Short<small>Gains if rental prices fall</small></button>
          </div>
          <label htmlFor="quantity">Quantity, GPU hours</label>
          <input id="quantity" inputMode="numeric" autoComplete="off" placeholder="1,000" value={quantityText} onChange={(e) => edit(setQuantity)(e.target.value)} />
          <label htmlFor="collateral">Collateral, USD</label>
          <input id="collateral" inputMode="decimal" autoComplete="off" placeholder="600.00" value={collateralText} onChange={(e) => edit(setCollateral)(e.target.value)} />
          <p className="hint">
            Free balance <Sealed handle={funds?.free}>{(v: bigint) => formatUsd(v)}</Sealed>{' '}
            {address && free === undefined && funds && (
              <button type="button" className="link" disabled={revealing} onClick={() => reveal([{ handle: funds.free, contract: house.address }])}>Decrypt</button>
            )}{' '}
            <a href="#/portfolio">Add collateral</a>
          </p>
          {problem && (quantityText || collateralText || !address || stale) && <p className="field-error">{problem}</p>}
          {!reviewing && <button className="button button-large" disabled={Boolean(problem) || order.busy}>Review order</button>}
          {!reviewing && (
            <ActionStatus action={order} success={<>Order processed. Its outcome is encrypted: <a href="#/portfolio">decrypt it in your portfolio</a> to see whether it was accepted.</>} />
          )}
        </form>

        <section>
          {!reviewing ? (
            <>
              <h2>Order preview</h2>
              <Rows rows={[
                ['Entry benchmark (simulated)', formatPrice(last.price)],
                ['Notional', preview ? formatUsd(preview.notional) : '–'],
                [`Initial margin (${formatBps(terms.initialMarginBps)})`, preview ? formatUsd(preview.initialMargin) : '–'],
                [`Maintenance margin (${formatBps(terms.maintenanceMarginBps)})`, preview ? formatUsd(preview.maintenanceMargin) : '–'],
                [`Opening fee (${formatBps(terms.feeBps)})`, preview ? formatUsd(preview.fee) : '–'],
                ['Estimated liquidation benchmark', preview?.liquidationPrice ? formatPrice(preview.liquidationPrice) : '–'],
                ['Most you can lose', collateral && preview ? formatUsd(collateral + preview.fee) : '–'],
              ]} />
              <p className="hint">Calculated on this device. Nothing is sent until you confirm.</p>
            </>
          ) : (
            <div className="review">
              <h2>Confirm your order</h2>
              <h3>Encrypted before it leaves this browser</h3>
              <Rows rows={[
                ['Direction', side === 'long' ? 'Long' : 'Short'],
                ['Quantity', `${formatQuantity(quantity!)} GPU hours`],
                ['Collateral', formatUsd(collateral!)],
                ['Fee, from your free balance', formatUsd(preview!.fee)],
              ]} />
              <h3>Visible to anyone</h3>
              <Rows rows={[
                ['Your wallet address', 'Yes'],
                ['Series and entry benchmark', `H100 ${seriesName(market)} at ${formatPrice(last.price)}`],
                ['That you opened a position', 'Yes'],
              ]} />
              <p className="hint">Margin is checked on encrypted values, so a failed check does not revert. The order is voided, no money moves, and only you can see that.</p>
              <div className="button-row">
                <button className="button button-large" onClick={order.run} disabled={order.busy}>Encrypt and submit</button>
                <button className="button button-secondary button-large" onClick={() => setReviewing(false)} disabled={order.busy}>Back</button>
              </div>
              <ActionStatus action={order} />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
