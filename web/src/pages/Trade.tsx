import { TrendingDown, TrendingUp } from 'lucide-react';
import { Slider } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { Drawer } from 'vaul';
import { useAccount } from 'wagmi';

import { house, useAction, useFunds, useMarkets, useNow, useOperator, usePrices } from '../chain';
import { ActionStatus, FieldError, LoadError, PageSkeleton, Rows, Sealed } from '../components/ui';
import { useConnectWallet } from '../components/wallet';
import { formatBalance, formatBps, formatDateTime, formatPrice, formatQuantity, formatUsd, parseQuantity, parseUsd } from '../format';
import { useIsPhone } from '../media';
import { useReveal } from '../reveal';
import { go } from '../route';
import { seriesName, shortName, units } from '../series';
import { previewOrder } from '../terms';

export default function TradePage({ marketId }: { marketId?: string }) {
  const { address } = useAccount();
  const wallet = useConnectWallet();
  const marketsQuery = useMarkets();
  const pricesQuery = usePrices();
  const { data: funds } = useFunds(address);
  const { data: operator } = useOperator();
  const { get, reveal, busy: revealing, error: revealError } = useReveal();
  const now = useNow();
  const phone = useIsPhone();
  const [side, setSide] = useState<'long' | 'short'>('long');
  const [quantityText, setQuantity] = useState('');
  const [collateralText, setCollateral] = useState('');
  const [reviewOf, setReviewOf] = useState<bigint>();
  const review = useRef<HTMLHeadingElement>(null);

  const { data: markets } = marketsQuery;
  const trading = markets?.filter((m) => now < Number(m.expiry)) ?? [];
  const market = trading.find((m) => m.id.toString() === marketId) ?? trading[0];
  const resources = [...new Set(trading.map((m) => m.params.resource))];
  // Tied to the series, so a review ends if its series expires and another takes its place.
  const reviewing = market !== undefined && reviewOf === market.id;
  useEffect(() => {
    if (reviewing && !phone) review.current?.focus();
  }, [reviewing, phone]);
  const last = market && pricesQuery.data?.[market.params.resource];
  const quantity = parseQuantity(quantityText);
  const collateral = parseUsd(collateralText);

  const order = useAction(
    async ({ encrypt, send }) => {
      const { handles, proof } = await encrypt(house.address, [
        { value: side === 'long', type: 'ebool' },
        { value: quantity!, type: 'euint32' },
        { value: collateral!, type: 'euint64' },
      ]);
      await send(house, 'openPosition', [market!.id, last!.price, ...handles, proof]);
    },
    { success: 'Order processed. Decrypt your portfolio to see if it was accepted.', onDone: () => go('portfolio') },
  );

  if (!markets || !pricesQuery.data) {
    if (marketsQuery.isError || pricesQuery.isError)
      return (
        <LoadError
          what="the market"
          retry={() => {
            void marketsQuery.refetch();
            void pricesQuery.refetch();
          }}
        />
      );
    return <PageSkeleton blocks={[6, 34]} />;
  }
  if (!market || !last) {
    return (
      <section className="card empty">
        <h1>No series is open</h1>
        <p>Every series has expired. Open the next one from the market page, then come back to trade it.</p>
        <a className="button" href="#/">
          Go to the market
        </a>
      </section>
    );
  }

  const terms = market.params;
  const unit = units(terms.unit);
  const price = BigInt(last.price);
  const preview = quantity ? previewOrder(terms, side, quantity, price, collateral ?? 0n) : undefined;
  const free = get(funds?.free) as bigint | undefined;
  // Money is shown to the cent, so the smallest collateral on offer rounds up to one.
  const minimum = preview && ((preview.initialMargin + 9_999n) / 10_000n) * 10_000n;

  const blocked = operator?.paused
    ? 'The operator has paused new positions.'
    : now - last.at > Number(terms.maxPriceAge)
      ? 'The price is too old to trade on. Advance it on the Market page first.'
      : undefined;
  const quantityProblem = !quantity
    ? unit === 'million tokens'
      ? 'Enter a whole number, in millions of tokens.'
      : `Enter a whole number of ${unit}.`
    : quantity > BigInt(terms.maxQuantity)
      ? `Enter ${formatQuantity(terms.maxQuantity)} ${unit} or less.`
      : undefined;
  const collateralProblem = !collateral
    ? 'Enter an amount in dollars.'
    : preview && collateral < preview.initialMargin
      ? `This size needs at least ${formatUsd(minimum!)}.`
      : preview && free !== undefined && collateral + preview.fee > free
        ? `This and the fee come to more than your ${formatBalance(free)} balance.`
        : undefined;
  const ready = !blocked && !quantityProblem && !collateralProblem;
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      order.reset();
      set(value);
    };

  const heading = (id?: string) => (
    <h2 {...(id && { id })} ref={review} tabIndex={-1}>
      Confirm your order
    </h2>
  );
  const confirm = quantity && collateral && preview && (
    <>
      <h3>Encrypted, only you can see</h3>
      <Rows
        rows={[
          ['Direction', side === 'long' ? 'Long' : 'Short'],
          ['Quantity', `${formatQuantity(quantity)} ${unit}`],
          ['Collateral', formatUsd(collateral)],
          ['Estimated liquidation price', preview.liquidationPrice ? formatPrice(preview.liquidationPrice) : 'None'],
          ['Fee, from your balance', formatUsd(preview.fee)],
        ]}
      />
      <h3>Public, anyone can see</h3>
      <Rows
        rows={[
          ['Series', `${shortName(terms.resource)}, ${seriesName(market)}`],
          ['Entry price', formatPrice(last.price)],
          ['Your wallet', 'Address and time of trade'],
        ]}
      />
      {/* The price can move during review. */}
      {!order.busy && !ready && (
        <FieldError>{blocked ?? quantityProblem ?? collateralProblem} Choose Edit to change your order.</FieldError>
      )}
      <p className="hint">If the order fails a margin or balance check, no money moves. Only you can see that it failed.</p>
      <div className="review-actions">
        <button className="button button-large" onClick={order.run} disabled={order.busy || !ready}>
          Encrypt and submit
        </button>
        <button
          className="button button-quiet button-large"
          onClick={() => {
            order.reset();
            setReviewOf(undefined);
          }}
          disabled={order.busy}
        >
          Edit
        </button>
      </div>
      <ActionStatus action={order} />
    </>
  );

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Open a position</h1>
          <p className="lede">Your browser encrypts the direction, size and collateral before anything is sent.</p>
        </div>
      </header>
      <div className="grid grid-trade">
        <form
          className="card ticket"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (address && ready) setReviewOf(market.id);
          }}
        >
          <fieldset disabled={reviewing} style={{ display: 'contents' }}>
            <div className="pair">
              <div>
                <label htmlFor="resource">Market</label>
                <select
                  id="resource"
                  value={terms.resource}
                  onChange={(e) => {
                    // A size in GPU hours means nothing in another unit.
                    order.reset();
                    setQuantity('');
                    setCollateral('');
                    go(`trade/${trading.find((m) => m.params.resource === e.target.value)!.id}`);
                  }}
                >
                  {resources.map((resource) => (
                    <option key={resource}>{resource}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="series">Series</label>
                <select id="series" value={market.id.toString()} onChange={(e) => go(`trade/${e.target.value}`)}>
                  {trading
                    .filter((m) => m.params.resource === terms.resource)
                    .map((m) => (
                      <option key={m.id.toString()} value={m.id.toString()}>
                        {seriesName(m)}, ends {formatDateTime(m.expiry)}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div role="group" aria-labelledby="side-label">
              <span className="label" id="side-label">
                Direction
              </span>
              <div className="sides">
                <button type="button" aria-pressed={side === 'long'} onClick={() => edit(setSide)('long')}>
                  <strong>
                    Long <TrendingUp aria-hidden="true" />
                  </strong>
                  <small>You gain if the price rises</small>
                </button>
                <button type="button" aria-pressed={side === 'short'} onClick={() => edit(setSide)('short')}>
                  <strong>
                    Short <TrendingDown aria-hidden="true" />
                  </strong>
                  <small>You gain if the price falls</small>
                </button>
              </div>
            </div>
            <div className="field-large">
              <label htmlFor="quantity">Quantity</label>
              <div className="affix">
                <input
                  id="quantity"
                  name="quantity"
                  enterKeyHint="next"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={formatQuantity(terms.maxQuantity / 5)}
                  value={quantityText}
                  aria-describedby="quantity-note"
                  aria-invalid={Boolean(quantityText && quantityProblem)}
                  onChange={(e) => edit(setQuantity)(e.target.value)}
                />
                <span aria-hidden="true">{unit}</span>
              </div>
              <Slider.Root
                className="slider"
                min={0}
                max={terms.maxQuantity}
                step={Math.max(1, Math.floor(terms.maxQuantity / 100))}
                value={[Math.min(Number(quantity ?? 0n), terms.maxQuantity)]}
                onValueChange={([hours]) => edit(setQuantity)(hours ? String(hours) : '')}
                disabled={reviewing}
              >
                <Slider.Track className="slider-track">
                  <Slider.Range className="slider-range" />
                </Slider.Track>
                <Slider.Thumb className="slider-thumb" aria-label="Drag to set the size" />
              </Slider.Root>
              {quantityText && quantityProblem ? (
                <FieldError id="quantity-note">{quantityProblem}</FieldError>
              ) : (
                <p className="hint" id="quantity-note">
                  {preview
                    ? `Worth ${formatUsd(preview.notional)} at today’s price.`
                    : `Whole ${unit} only, up to ${formatQuantity(terms.maxQuantity)}.`}
                </p>
              )}
            </div>
            <div className="field-large">
              <label htmlFor="collateral">Collateral</label>
              <div className="affix">
                <input
                  id="collateral"
                  name="collateral"
                  enterKeyHint="go"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="600.00"
                  value={collateralText}
                  aria-describedby="collateral-note"
                  aria-invalid={Boolean(collateralText && collateralProblem)}
                  onChange={(e) => edit(setCollateral)(e.target.value)}
                />
                <span aria-hidden="true">USD</span>
              </div>
              {collateralText && collateralProblem ? (
                <FieldError id="collateral-note">{collateralProblem}</FieldError>
              ) : (
                <p className="hint" id="collateral-note">
                  The most you can lose is this amount and the opening fee. You can close before the series expires.
                </p>
              )}
              <div className="row small">
                <span className="muted">
                  Trading balance <Sealed handle={funds?.free}>{(v: bigint) => formatBalance(v)}</Sealed>
                </span>
                {address && free === undefined && funds && (
                  <button
                    type="button"
                    className="link"
                    disabled={revealing}
                    onClick={() => reveal([{ handle: funds.free, contract: house.address }])}
                  >
                    Decrypt balance
                  </button>
                )}
                {minimum !== undefined && !quantityProblem && (
                  <button type="button" className="link" onClick={() => edit(setCollateral)((Number(minimum) / 1e6).toFixed(2))}>
                    Use minimum
                  </button>
                )}
                {address && (
                  <a className="link" href="#/funds/deposit">
                    Add funds
                  </a>
                )}
              </div>
              {revealError && <FieldError>{revealError}</FieldError>}
            </div>
          </fieldset>
          {blocked && <FieldError>{blocked}</FieldError>}
          {address ? (
            <button className="button button-large button-wide" disabled={!ready || reviewing}>
              Review order
            </button>
          ) : (
            <button type="button" className="button button-large button-wide" disabled={wallet.isPending} onClick={wallet.run}>
              Connect wallet to trade
            </button>
          )}
        </form>

        {!reviewing || phone ? (
          <section className="card sticky" aria-labelledby="preview-title">
            <div className="card-head">
              <h2 id="preview-title">Before you trade</h2>
              <span className="tag">Simulated price</span>
            </div>
            <Rows
              rows={[
                [`Entry price, per ${terms.unit}`, formatPrice(last.price)],
                ...(preview && !quantityProblem
                  ? ([
                      ['Position value', formatUsd(preview.notional)],
                      [`Initial margin (${formatBps(terms.initialMarginBps)})`, formatUsd(preview.initialMargin)],
                      [`Maintenance margin (${formatBps(terms.maintenanceMarginBps)})`, formatUsd(preview.maintenanceMargin)],
                      [`Opening fee (${formatBps(terms.feeBps)})`, formatUsd(preview.fee)],
                      ...(collateral && !collateralProblem
                        ? [
                            ['Estimated liquidation price', preview.liquidationPrice ? formatPrice(preview.liquidationPrice) : 'None'],
                            ['Most you can lose', formatUsd(collateral + preview.fee)],
                          ]
                        : []),
                    ] as [string, string][])
                  : []),
              ]}
            />
            <p className="hint">
              {preview
                ? 'Worked out on this device. Nothing is sent until you confirm.'
                : 'Enter a quantity to see margin, fee and liquidation price.'}
            </p>
          </section>
        ) : (
          <section className="card review sticky" aria-labelledby="review-title">
            {heading('review-title')}
            {confirm}
          </section>
        )}
      </div>
      {phone && (
        <Drawer.Root
          open={reviewing}
          dismissible={!order.busy}
          onOpenChange={(open) => {
            if (!open) edit(setReviewOf)(undefined);
          }}
        >
          <Drawer.Portal>
            <Drawer.Overlay className="overlay" />
            <Drawer.Content
              className="drawer review"
              aria-describedby={undefined}
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                review.current?.focus();
              }}
            >
              <Drawer.Handle className="drawer-handle" />
              <Drawer.Title asChild>{heading()}</Drawer.Title>
              {confirm}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}
    </>
  );
}
