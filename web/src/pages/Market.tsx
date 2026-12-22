import NumberFlow from '@number-flow/react';
import { memo, useEffect, useRef, useState } from 'react';
import { useAccount } from 'wagmi';

import {
  house,
  MARKET_STATUS,
  oracle,
  useAction,
  useBenchmark,
  useIsReporter,
  useMarkets,
  useNow,
  type Market,
  type Round,
} from '../chain';
import { Halftone } from '../components/Halftone';
import { PriceChart } from '../components/PriceChart';
import { ActionStatus, AmountForm, LoadError, PageSkeleton, Rows } from '../components/ui';
import { formatBps, formatDateTime, formatDuration, formatPrice, formatQuantity, parseUsd } from '../format';
import { seriesName } from '../series';

const PRICE_FORMAT = { style: 'currency', currency: 'USD', minimumFractionDigits: 4 } as const;

/** One dot per day for a series of days, or per five minutes for a one-hour one. */
function Life({ market, now }: { market: Market; now: number }) {
  const duration = Number(market.params.duration);
  const days = Math.round(duration / 86_400);
  const dots = days >= 5 ? Math.min(30, days) : 12;
  const elapsed = Math.min(1, Math.max(0, (now - Number(market.openedAt)) / duration));
  const on = Math.floor(elapsed * dots);
  return (
    <div className="life" role="img" aria-label={`${Math.round(elapsed * 100)}% of this series has passed`}>
      {Array.from({ length: dots }, (_, i) => (
        <i key={i} data-on={i < on || undefined} />
      ))}
    </div>
  );
}

const Series = memo(function Series({ market, rounds, now }: { market: Market; rounds: Round[]; now: number }) {
  const { address } = useAccount();
  const settlement = rounds.find((r) => r.at >= Number(market.expiry));
  const fix = useAction(({ send }) => send(house, 'fixSettlementPrice', [market.id, settlement!.id]), {
    success: 'Settlement price fixed. Positions can now settle.',
  });
  const roll = useAction(({ send }) => send(house, 'rollMarket', [market.id]), { success: 'Next series opened.' });
  const expired = now >= Number(market.expiry);
  const unfixed = expired && market.settlementPrice === 0;
  return (
    <li className="card series-item">
      <div>
        <div className="row">
          <h3>
            {seriesName(market)} <span className="muted">#{market.id.toString()}</span>
          </h3>
          <span className="tag">{expired && market.status === 0 ? MARKET_STATUS[1] : MARKET_STATUS[market.status]}</span>
        </div>
        <p className="muted small">
          {expired
            ? `Expired ${formatDateTime(market.expiry)}`
            : `Expires ${formatDateTime(market.expiry)}, in ${formatDuration(Number(market.expiry) - now)}`}
          {market.settlementPrice > 0 && `. Settling at ${formatPrice(market.settlementPrice)}`}
        </p>
      </div>
      <Life market={market} now={now} />
      <div>
        <div className="row">
          {!expired && (
            <a className="button button-quiet" href={`#/trade/${market.id}`}>
              Trade this series
            </a>
          )}
          {unfixed && (
            <button className="button button-quiet" disabled={!settlement || !address || fix.busy} onClick={fix.run}>
              Fix settlement price
            </button>
          )}
          {expired && market.successor === 0n && (
            <button className="button button-quiet" disabled={!address || roll.busy} onClick={roll.run}>
              Open next series
            </button>
          )}
        </div>
        {unfixed && !settlement && <p className="hint">Needs a price published after expiry. Advance the price below first.</p>}
        {expired && !address && <p className="hint">Connect a wallet to do this.</p>}
        <ActionStatus action={fix} />
        <ActionStatus action={roll} />
      </div>
    </li>
  );
});

function Simulation({ price }: { price: number }) {
  const { address } = useAccount();
  const { data: reporter } = useIsReporter(address);
  const [text, setText] = useState('');
  const success = 'New price published.';
  const advance = useAction(({ send }) => send(oracle, 'advanceSimulation'), { success });
  const report = useAction(({ send }) => send(oracle, 'reportPrice', [Number(parseUsd(text))]), { success, onDone: () => setText('') });
  const target = parseUsd(text);
  const problem =
    target === undefined
      ? 'Enter a price in dollars, such as 2.45.'
      : target < 1_000_000n || target > 5_000_000n
        ? 'Enter a price between $1.00 and $5.00.'
        : Math.abs(Number(target) - price) > price * 0.25
          ? 'One update can move the price by at most 25%.'
          : undefined;
  return (
    <section className="card stack" id="simulate" aria-labelledby="simulate-title">
      <div>
        <h2 id="simulate-title">Move the price</h2>
        <p className="muted">
          The price is simulated, so it changes only when someone publishes an update. Anyone can advance it by one random step of up to 3%.
        </p>
      </div>
      <div>
        <button className="button button-quiet" disabled={!address || advance.busy} onClick={advance.run}>
          Advance price
        </button>
        {!address && <p className="hint">Connect a wallet to do this.</p>}
        <ActionStatus action={advance} />
      </div>
      {reporter && (
        <AmountForm
          label="Set a price"
          submit="Publish"
          value={text}
          onChange={setText}
          action={report}
          problem={problem}
          hint="Your wallet may publish any price within 25% of the current one."
        />
      )}
    </section>
  );
}

export function MarketPage({ focus }: { focus?: string }) {
  const marketsQuery = useMarkets();
  const roundsQuery = useBenchmark();
  const now = useNow();
  const { data: markets } = marketsQuery;
  const { data: rounds } = roundsQuery;
  const ready = Boolean(markets && rounds);
  const scrolled = useRef<string>(undefined);
  useEffect(() => {
    if (!ready || !focus || scrolled.current === focus) return;
    scrolled.current = focus;
    document.getElementById(focus)?.scrollIntoView({ block: 'center' });
  }, [ready, focus]);

  if (!markets || !rounds) {
    if (marketsQuery.isError || roundsQuery.isError)
      return (
        <LoadError
          what="the market"
          retry={() => {
            void marketsQuery.refetch();
            void roundsQuery.refetch();
          }}
        />
      );
    return <PageSkeleton blocks={[27, 12, 24]} />;
  }
  const last = rounds[rounds.length - 1];
  const dayAgo = [...rounds].reverse().find((r) => r.at <= last.at - 86_400);
  const change = dayAgo && ((last.price - dayAgo.price) / dayAgo.price) * 100;
  const terms = markets[0].params;
  const stale = now - last.at > Number(terms.maxPriceAge);
  // An expired series stays until it has a settlement price and a successor. Test runs of a few minutes need no successor.
  const open = markets.filter(
    (m) => now < Number(m.expiry) || m.settlementPrice === 0 || (m.successor === 0n && Number(m.params.duration) >= 3_600),
  );

  return (
    <>
      <div className="grid grid-market">
        <section className="hero">
          <Halftone />
          <h1>Trade GPU compute in private</h1>
          <p>Hedge the hourly price of an {terms.resource} without showing rivals how much compute you need.</p>
          <div className="row">
            <a className="button button-large" href="#/trade">
              Open a position
            </a>
            <a className="button button-large button-quiet" href="#/start">
              Start in 3 steps
            </a>
          </div>
        </section>
        <section className="card" aria-labelledby="price-title">
          <div className="quote-label">
            <h2 id="price-title">{terms.resource}, per hour</h2>
            <span className="tag">Simulated</span>
          </div>
          <p className="quote-price">
            <NumberFlow value={last.price / 1e6} locales="en-US" format={PRICE_FORMAT} />
          </p>
          <p className="muted">
            {change !== undefined && (
              <>
                <span className={change >= 0 ? 'gain' : 'loss'}>
                  {change >= 0 ? 'Up' : 'Down'} {Math.abs(change).toFixed(2)}%
                </span>{' '}
                in 24 hours.{' '}
              </>
            )}
            Updated {formatDuration(Math.max(0, now - last.at))} ago.
          </p>
          {stale && (
            <p className="loss">
              This price is too old to trade on. <a href="#/market/simulate">Advance it</a> first.
            </p>
          )}
          <PriceChart rounds={rounds} now={Math.floor(now / 60) * 60} />
        </section>
      </div>
      <section aria-labelledby="series-title">
        <div className="page-head">
          <h2 id="series-title">Series</h2>
        </div>
        <ul className="grid grid-third grid-stretch">
          {open.map((m) => (
            <Series key={m.id.toString()} market={m} rounds={rounds} now={now} />
          ))}
        </ul>
      </section>
      <div className="grid grid-wide">
        <section className="card" aria-labelledby="terms-title">
          <div className="card-head">
            <h2 id="terms-title">Contract terms</h2>
          </div>
          <Rows
            rows={[
              ['Tracks', `${terms.resource} rental price`],
              ['Contract size', `1 ${terms.unit}`],
              ['Settles in', 'cUSDC. No GPU time is delivered'],
              ['Settlement price', 'First price published at or after expiry'],
              ['Price limits', `${formatPrice(markets[0].floorPrice)} to ${formatPrice(markets[0].capPrice)}`],
              ['Initial margin', formatBps(terms.initialMarginBps)],
              ['Maintenance margin', formatBps(terms.maintenanceMarginBps)],
              ['Opening fee', formatBps(terms.feeBps)],
              ['Liquidation fee', formatBps(terms.liquidationFeeBps)],
              ['Largest position', `${formatQuantity(terms.maxQuantity)} GPU hours`],
            ]}
          />
        </section>
        <Simulation price={last.price} />
      </div>
    </>
  );
}
