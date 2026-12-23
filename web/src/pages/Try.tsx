import { LockOpen } from 'lucide-react';
import type { Hex } from 'viem';
import { useAccount } from 'wagmi';

import { sameAddress, useAccess, useMarkets, useSpecimen } from '../chain';
import { positionHandles } from '../components/position';
import { Address, FieldError, LoadError, PageSkeleton, Private, Public, Rows } from '../components/ui';
import { ConnectButton } from '../components/wallet';
import { formatDateTime, formatPrice, formatQuantity, formatSignedUsd, formatUsd, shortHex } from '../format';
import { useReveal } from '../reveal';
import { seriesName, shortName, units } from '../series';

const answer = (allowed: boolean) => (allowed ? 'Yes' : 'No');

export default function TryPage() {
  const { address } = useAccount();
  const specimen = useSpecimen(address);
  const markets = useMarkets();
  const p = specimen.data;
  const access = useAccess(p?.quantity as Hex | undefined, p?.trader, address);
  const { get, reveal, busy, error } = useReveal();
  const market = markets.data?.find((m) => m.id === p?.marketId);

  if (specimen.isError || markets.isError)
    return (
      <LoadError
        what="this trade"
        retry={() => {
          void specimen.refetch();
          void markets.refetch();
        }}
      />
    );
  if (p === null)
    return (
      <section className="card empty">
        <h1>There is no trade to read yet</h1>
        <p>Open the first position, then come back with another wallet.</p>
        <a className="button" href="#/trade">
          Open a position
        </a>
      </section>
    );
  if (!p || !market)
    return (
      <>
        <header className="page-head">
          <div>
            <h1>Try to read this trade</h1>
            <p className="lede">
              Finding a live trade that belongs to another wallet. This page shows everything the chain returns about it.
            </p>
          </div>
        </header>
        <PageSkeleton blocks={[22, 14]} />
      </>
    );

  const mine = sameAddress(address, p.trader);
  /** The ciphertext reference exactly as the chain returns it, or the value once its owner decrypts it. */
  const stored = (handle: string, show: (value: never) => string) => {
    const value = get(handle as Hex);
    if (value !== undefined) return <span className="revealed">{(show as (v: bigint | boolean) => string)(value)}</span>;
    return (
      <span className="mono" translate="no" title={handle}>
        <span className="sr">Encrypted: </span>
        {shortHex(handle)}
      </span>
    );
  };
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Try to read this trade</h1>
          <p className="lede">
            {mine
              ? `Position #${p.id} is your own, so you can decrypt it. Connect another wallet to see what everyone else gets.`
              : `Position #${p.id} is a live trade that belongs to another wallet. This is everything the chain returns about it.`}
          </p>
        </div>
      </header>
      <div className="grid grid-half grid-stretch">
        <section className="card" aria-labelledby="open-title">
          <div className="card-head">
            <h2 id="open-title">What you can read</h2>
            <Public />
          </div>
          <Rows
            rows={[
              ['Owner', <Address value={p.trader} />],
              ['Series', `${shortName(market.params.resource)}, ${seriesName(market)} #${market.id}`],
              ['Entry price', formatPrice(p.entryPrice)],
              ['Opened', formatDateTime(p.openedAt)],
              ['Last margin check', formatDateTime(p.lastRiskAt)],
              ['Position page', <a href={`#/position/${p.id}`}>#{p.id.toString()}</a>],
            ]}
          />
        </section>
        <section className="card" aria-labelledby="sealed-title">
          <div className="card-head">
            <h2 id="sealed-title">{mine ? 'What only you can read' : 'What you can’t'}</h2>
            <Private />
          </div>
          <Rows
            rows={[
              ['Direction', stored(p.isLong, (v: boolean) => (v ? 'Long' : 'Short'))],
              ['Quantity', stored(p.quantity, (v: bigint) => `${formatQuantity(v)} ${units(market.params.unit)}`)],
              ['Collateral', stored(p.collateral, (v: bigint) => formatUsd(v))],
              ['Equity', stored(p.equity, (v: bigint) => formatUsd(v))],
              ['Profit or loss', stored(p.pnl, (v: bigint) => formatSignedUsd(get(p.pnlIsProfit as Hex) === false ? -v : v))],
              ['Liquidated', stored(p.liquidated, answer)],
            ]}
          />
        </section>
      </div>
      <div className="grid grid-half">
        <section className="card stack" aria-labelledby="attempt-title">
          <h2 id="attempt-title">Ask for the numbers</h2>
          <p>
            {address
              ? 'Your wallet signs a free request, with no gas and no transaction. Zama’s network checks who may decrypt each value before it answers.'
              : 'Connect any wallet to try. It takes one free signature, with no gas and no transaction.'}
          </p>
          <div>
            {address ? (
              <button className="button" disabled={busy} onClick={() => reveal(positionHandles(p))}>
                <LockOpen aria-hidden="true" />
                {busy ? 'Asking the network…' : mine ? 'Decrypt my trade' : 'Try to decrypt it'}
              </button>
            ) : (
              <ConnectButton />
            )}
          </div>
          {error && <FieldError>{error}</FieldError>}
        </section>
        <section className="card" aria-labelledby="access-title">
          <div className="card-head">
            <h2 id="access-title">Who may decrypt it</h2>
          </div>
          {access.data ? (
            <Rows
              rows={[
                ['Its owner', answer(access.data.owner)],
                ['Obsura’s operator', answer(access.data.operator)],
                ['Your wallet', access.data.you === undefined ? 'Connect to check' : answer(access.data.you)],
                ['Everyone, without a wallet', answer(access.data.everyone)],
              ]}
            />
          ) : access.isError ? (
            <p className="muted">Couldn’t read the access list. It will try again in a few seconds.</p>
          ) : (
            <span className="skeleton" style={{ height: '11rem' }} />
          )}
          <p className="hint">
            Read just now from Zama’s access list, for the quantity. Obsura’s contract is also on it, because it computes on the encrypted
            value.
          </p>
        </section>
      </div>
    </>
  );
}
