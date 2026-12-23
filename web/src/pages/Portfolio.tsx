import { EyeOff, LockOpen } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Hex } from 'viem';
import { useAccount } from 'wagmi';

import { house, useFunds, useMarkets, useOperator, usePositions, type Position } from '../chain';
import { Pnl, positionHandles, SignedUsd, Status } from '../components/position';
import { ConnectPrompt, FieldError, LoadError, PageSkeleton, Sealed } from '../components/ui';
import { formatPrice, formatQuantity, formatUsd } from '../format';
import { useReveal } from '../reveal';
import { go } from '../route';
import { shortName, units } from '../series';

/** Sums one encrypted field over positions, or returns undefined until every value is decrypted. */
function useTotals(open: Position[]) {
  const { get } = useReveal();
  const sum = (read: (p: Position) => bigint | undefined) => {
    let total = 0n;
    for (const p of open) {
      const value = read(p);
      if (value === undefined) return undefined;
      total += value;
    }
    return total;
  };
  return {
    equity: sum((p) => get(p.equity as Hex) as bigint | undefined),
    collateral: sum((p) => get(p.collateral as Hex) as bigint | undefined),
    pnl: sum((p) => {
      const [pnl, profit] = [get(p.pnl as Hex) as bigint | undefined, get(p.pnlIsProfit as Hex)];
      return pnl === undefined || profit === undefined ? undefined : profit ? pnl : -pnl;
    }),
  };
}

function FindPosition() {
  const { data: operator } = useOperator();
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const count = operator?.positions ?? 0;
  const id = Number(text.replace('#', ''));
  const problem =
    count === 0
      ? 'No positions have been opened yet.'
      : Number.isInteger(id) && id >= 1 && id <= count
        ? undefined
        : `Enter a number from 1 to ${count}.`;
  return (
    <section className="card find" aria-labelledby="find-title">
      <div className="card-head">
        <h2 id="find-title">Find any position</h2>
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!problem) go(`position/${id}`);
        }}
      >
        <label htmlFor="find">Position number</label>
        <div className="amount-row">
          <input
            id="find"
            inputMode="numeric"
            autoComplete="off"
            value={text}
            aria-invalid={touched && Boolean(problem)}
            aria-describedby="find-note"
            onChange={(e) => {
              setTouched(false);
              setText(e.target.value.trim());
            }}
          />
          <button className="button button-quiet">Open</button>
        </div>
        {touched && problem ? (
          <FieldError id="find-note">{problem}</FieldError>
        ) : (
          <p className="hint" id="find-note">
            Anyone can check the margin of a position, or settle it after expiry. Only its owner can close it early or read its values.
          </p>
        )}
      </form>
    </section>
  );
}

export default function PortfolioPage() {
  const { address } = useAccount();
  const query = usePositions(address);
  const { data: markets } = useMarkets();
  const { data: funds } = useFunds(address);
  const { reveal, hide, busy, any, error } = useReveal();
  const positions = query.data;
  const terms = (p: Position) => markets?.find((m) => m.id === p.marketId)?.params;
  const open = positions?.filter((p) => p.status === 3) ?? [];
  const totals = useTotals(open);

  if (!address)
    return (
      <>
        <ConnectPrompt title="Portfolio">
          Connect a wallet to see its positions. Their values stay encrypted until you decrypt them.
        </ConnectPrompt>
        <FindPosition />
      </>
    );
  if (!positions)
    return query.isError ? <LoadError what="your positions" retry={() => void query.refetch()} /> : <PageSkeleton blocks={[6, 10, 20]} />;

  const total = (value: bigint | undefined, show: (v: bigint) => ReactNode) =>
    value === undefined ? <Sealed handle={undefined} /> : <span className="revealed">{show(value)}</span>;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Portfolio</h1>
          <p className="lede">Decrypting takes a signature and costs nothing. Values stay in this tab and disappear when you close it.</p>
        </div>
        <div className="row">
          {any && (
            <button className="button button-quiet" onClick={hide}>
              <EyeOff aria-hidden="true" />
              Hide values
            </button>
          )}
          <button
            className="button"
            disabled={busy || !funds}
            onClick={() => reveal([...positions.flatMap(positionHandles), { handle: funds!.free, contract: house.address }])}
          >
            <LockOpen aria-hidden="true" />
            {busy ? 'Decrypting…' : 'Decrypt portfolio'}
          </button>
        </div>
      </header>
      {error && <FieldError>{error}</FieldError>}
      <div className="tiles">
        <div className="card tile">
          <h2>Equity in open positions</h2>
          <p className="figure">{total(totals.equity, formatUsd)}</p>
        </div>
        <div className="card tile">
          <h2>Unrealised PnL</h2>
          <p className="figure">
            {total(totals.pnl, (v) => (
              <SignedUsd value={v} />
            ))}
          </p>
        </div>
        <div className="card tile">
          <h2>Trading balance</h2>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <p className="figure">
              <Sealed handle={funds?.free}>{(v: bigint) => formatUsd(v)}</Sealed>
            </p>
            <a className="link" href="#/funds">
              Manage funds
            </a>
          </div>
        </div>
      </div>
      <section className="card" aria-labelledby="positions-title">
        <div className="card-head">
          <h2 id="positions-title">Positions</h2>
          <span className="muted small">
            {open.length} open, {positions.length - open.length} finished
          </span>
        </div>
        {positions.length === 0 ? (
          <div className="empty">
            <h3>No positions yet</h3>
            <p>Deposit funds, then open your first position. The 1-hour demo series lets you see one through to settlement today.</p>
            <div className="row">
              <a className="button" href="#/funds">
                Add funds
              </a>
              <a className="button button-quiet" href="#/trade">
                Open a position
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Positions table">
              <table className="positions">
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Status</th>
                    <th>Direction</th>
                    <th className="num">Quantity</th>
                    <th className="num">Entry price</th>
                    <th className="num">Collateral</th>
                    <th className="num">PnL</th>
                    <th className="num">Equity</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((p) => (
                    <tr key={p.id.toString()}>
                      <td data-label="Position">
                        <a className="link" href={`#/position/${p.id}`}>
                          {shortName(terms(p)?.resource ?? 'Position')} #{p.id.toString()}
                        </a>
                      </td>
                      <td data-label="Status">
                        <Status position={p} />
                      </td>
                      <td data-label="Direction">
                        <Sealed handle={p.isLong as Hex}>{(v: boolean) => (v ? 'Long' : 'Short')}</Sealed>
                      </td>
                      <td data-label="Quantity" className="num">
                        <Sealed handle={p.quantity as Hex}>{(v: bigint) => `${formatQuantity(v)} ${units(terms(p)?.unit ?? '')}`}</Sealed>
                      </td>
                      <td data-label="Entry price" className="num">
                        {formatPrice(p.entryPrice)}
                      </td>
                      <td data-label="Collateral" className="num">
                        <Sealed handle={p.collateral as Hex}>{(v: bigint) => formatUsd(v)}</Sealed>
                      </td>
                      <td data-label="PnL" className="num">
                        <Pnl position={p} />
                      </td>
                      <td data-label="Equity" className="num">
                        <Sealed handle={p.equity as Hex}>{(v: bigint) => formatUsd(v)}</Sealed>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">PnL and equity date from each position’s last margin check. Open a position to update them.</p>
          </>
        )}
      </section>
      <FindPosition />
    </>
  );
}
