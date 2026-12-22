import { useState } from 'react';
import { useAccount } from 'wagmi';

import {
  house, MARKET_STATUS, oracle, useAction, useBenchmark, useIsReporter, useMarkets, useNow, type Market, type Round,
} from '../chain';
import { PriceChart } from '../components/PriceChart';
import { ActionStatus, AmountForm, Rows } from '../components/ui';
import { formatBps, formatDateTime, formatDuration, formatPrice, formatQuantity, parseUsd } from '../format';

/** "30-day series", or "1-hour demo series" for anything shorter than a day. */
export const seriesName = (market: Market) => {
  const seconds = Number(market.params.duration);
  if (seconds >= 86_400) return `${Math.round(seconds / 86_400)}-day series`;
  return `${seconds >= 3_600 ? `${Math.round(seconds / 3_600)}-hour` : `${Math.round(seconds / 60)}-minute`} demo series`;
};

function Series({ market, rounds, now }: { market: Market; rounds: Round[]; now: number }) {
  const settlement = rounds.find((r) => r.at >= Number(market.expiry));
  const fix = useAction(({ send }) => send(house, 'fixSettlementPrice', [market.id, settlement!.id]));
  const roll = useAction(({ send }) => send(house, 'rollMarket', [market.id]));
  const expired = now >= Number(market.expiry);
  return (
    <li>
      <div>
        <strong>{seriesName(market)} <span className="muted">#{market.id.toString()}</span></strong>
        <span className="muted">
          {expired ? `Expired ${formatDateTime(market.expiry)}` : `Expires ${formatDateTime(market.expiry)}, in ${formatDuration(Number(market.expiry) - now)}`}
        </span>
      </div>
      <span className="muted">{expired && market.status === 0 ? MARKET_STATUS[1] : MARKET_STATUS[market.status]}{market.settlementPrice > 0 && ` at ${formatPrice(market.settlementPrice)}`}</span>
      <div className="series-actions">
        {!expired && <a className="button" href={`#/trade/${market.id}`}>Trade</a>}
        {expired && market.settlementPrice === 0 && (
          <button className="button button-secondary" disabled={!settlement || fix.busy} onClick={fix.run}
            title={settlement ? undefined : 'Needs a benchmark published after expiry'}>Fix settlement price</button>
        )}
        {expired && market.successor === 0n && <button className="button button-secondary" disabled={roll.busy} onClick={roll.run}>Open next series</button>}
      </div>
      {(fix.busy || fix.error) && <ActionStatus action={fix} />}
      {(roll.busy || roll.error) && <ActionStatus action={roll} />}
    </li>
  );
}

function Simulation({ price }: { price: number }) {
  const { address } = useAccount();
  const { data: reporter } = useIsReporter(address);
  const [text, setText] = useState('');
  const advance = useAction(({ send }) => send(oracle, 'advanceSimulation'));
  const report = useAction(({ send }) => send(oracle, 'reportPrice', [Number(parseUsd(text))]), () => setText(''));
  const target = parseUsd(text);
  const problem =
    target === undefined ? 'Enter a price in dollars.'
    : target < 1_000_000n || target > 5_000_000n ? 'Prices stay between $1.00 and $5.00.'
    : Math.abs(Number(target) - price) > price * 0.25 ? 'One update can move the price by at most 25%.' : undefined;
  return (
    <section>
      <h2>Move the simulation</h2>
      <p className="before-action">The benchmark is simulated, so it changes only when someone publishes a round. Anyone can advance it by one random step of up to 3%.</p>
      <button className="button button-secondary" disabled={!address || advance.busy} onClick={advance.run}>Advance benchmark</button>
      {!address && <p className="hint">Connect a wallet to do this.</p>}
      <ActionStatus action={advance} success="New benchmark published." />
      {reporter && (
        <AmountForm label="Publish a chosen price" submit="Publish" value={text} onChange={setText} action={report} problem={problem}
          hint="Your wallet has the reporter role." success="New benchmark published." />
      )}
    </section>
  );
}

export function MarketPage() {
  const { data: markets } = useMarkets();
  const { data: rounds } = useBenchmark();
  const now = useNow();
  if (!markets || !rounds) return <p className="loading">Reading the market from BNB testnet…</p>;
  const last = rounds[rounds.length - 1];
  const dayAgo = [...rounds].reverse().find((r) => r.at <= last.at - 86_400);
  const change = dayAgo && ((last.price - dayAgo.price) / dayAgo.price) * 100;
  const terms = markets[0].params;
  const stale = now - last.at > Number(terms.maxPriceAge);
  const open = markets.filter((m) => now < Number(m.expiry) || m.successor === 0n || m.settlementPrice === 0);

  return (
    <>
      <header className="page-head">
        <h1>{terms.resource} compute futures</h1>
        <p className="lede">Cash-settled exposure to the price of renting an H100 for an hour. Your size, direction and results stay encrypted onchain.</p>
      </header>
      <div className="split">
        <section>
          <div className="quote">
            <p className="quote-label">Benchmark, USD per {terms.unit} <span className="tag tag-sim">Simulated</span></p>
            <p className="quote-price">{formatPrice(last.price)}</p>
            <p className="muted">
              {change !== undefined && <span className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? '+' : '−'}{Math.abs(change).toFixed(2)}% in 24h. </span>}
              Published {formatDuration(now - last.at)} ago.
              {stale && <strong className="down"> Too old to trade on. Advance the simulation below.</strong>}
            </p>
          </div>
          <PriceChart rounds={rounds} now={now} />
        </section>
        <aside>
          <h2>Series</h2>
          <ul className="series">{open.map((m) => <Series key={m.id.toString()} market={m} rounds={rounds} now={now} />)}</ul>
        </aside>
      </div>
      <div className="split">
        <section>
          <h2>Contract terms</h2>
          <Rows rows={[
            ['Underlying', `${terms.resource} rental benchmark`],
            ['Contract unit', `1 ${terms.unit}`],
            ['Settlement', `Cash, in cUSDC. No GPU capacity is delivered.`],
            ['Settlement price', 'First benchmark published at or after expiry'],
            ['Price bounds', `${formatPrice(markets[0].floorPrice)} to ${formatPrice(markets[0].capPrice)}`],
            ['Initial margin', formatBps(terms.initialMarginBps)],
            ['Maintenance margin', formatBps(terms.maintenanceMarginBps)],
            ['Opening fee', formatBps(terms.feeBps)],
            ['Liquidation fee', formatBps(terms.liquidationFeeBps)],
            ['Largest position', `${formatQuantity(terms.maxQuantity)} GPU hours`],
          ]} />
        </section>
        <aside><Simulation price={last.price} /></aside>
      </div>
    </>
  );
}
