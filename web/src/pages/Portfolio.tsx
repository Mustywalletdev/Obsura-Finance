import type { Hex } from 'viem';
import { useAccount } from 'wagmi';

import { house, POSITION_STATUS, usePositions, type Position } from '../chain';
import { Funds } from '../components/Funds';
import { Sealed } from '../components/ui';
import { formatPrice, formatQuantity, formatSignedUsd, formatUsd } from '../format';
import { useReveal } from '../reveal';

export const positionHandles = (p: Position) =>
  ([p.accepted, p.isLong, p.quantity, p.notional, p.collateral, p.fee, p.pnlIsProfit, p.pnl, p.equity, p.maintenanceMargin, p.liquidated, p.payout] as Hex[])
    .map((handle) => ({ handle, contract: house.address }));

export function Pnl({ position }: { position: Position }) {
  const { get } = useReveal();
  const profit = get(position.pnlIsProfit as Hex);
  return (
    <Sealed handle={position.pnl as Hex}>
      {(v: bigint) => {
        const signed = profit ? v : -v;
        return <span className={signed > 0n ? 'up' : signed < 0n ? 'down' : ''}>{formatSignedUsd(signed)}</span>;
      }}
    </Sealed>
  );
}

/** Public status, refined by the private outcome once the owner has decrypted it. */
export function Status({ position }: { position: Position }) {
  const { get } = useReveal();
  if (get(position.accepted as Hex) === false) return <>Voided</>;
  if (get(position.liquidated as Hex) === true) return <>Liquidated</>;
  return <>{POSITION_STATUS[position.status]}</>;
}

export function PortfolioPage() {
  const { address } = useAccount();
  const { data: positions } = usePositions(address);
  const { reveal, hide, busy, any, error } = useReveal();
  if (!address) {
    return (
      <header className="page-head"><h1>Portfolio</h1>
        <p className="lede">Connect a wallet to see its positions. Values stay sealed until you decrypt them.</p></header>
    );
  }
  return (
    <>
      <header className="page-head page-head-row">
        <div>
          <h1>Portfolio</h1>
          <p className="lede">Decrypting asks for a signature, not a transaction. Values are shown in this tab only and are cleared when you close it.</p>
        </div>
        <div className="button-row">
          {any && <button className="button button-secondary" onClick={hide}>Hide values</button>}
          <button className="button" disabled={busy || !positions?.length} onClick={() => reveal(positions!.flatMap(positionHandles))}>
            {busy ? 'Decrypting…' : 'Decrypt my positions'}
          </button>
        </div>
      </header>
      {error && <p className="field-error">{error}</p>}
      <section>
        <h2>Positions</h2>
        {!positions ? <p className="loading">Reading your positions…</p>
        : positions.length === 0 ? <p>No positions yet. Deposit collateral below, then <a href="#/trade">open one</a>.</p>
        : (
          <div className="table-wrap">
            <table className="positions">
              <thead><tr>
                <th>Position</th><th>Status</th><th>Direction</th><th className="num">GPU hours</th><th className="num">Entry</th>
                <th className="num">Collateral</th><th className="num">PnL</th><th className="num">Equity</th><th className="num">Maintenance</th>
              </tr></thead>
              <tbody>{positions.map((p) => (
                <tr key={p.id.toString()}>
                  <td data-label="Position"><a href={`#/position/${p.id}`}>H100 #{p.id.toString()}</a></td>
                  <td data-label="Status"><Status position={p} /></td>
                  <td data-label="Direction"><Sealed handle={p.isLong as Hex}>{(v: boolean) => (v ? 'Long' : 'Short')}</Sealed></td>
                  <td data-label="GPU hours" className="num"><Sealed handle={p.quantity as Hex}>{(v: bigint) => formatQuantity(v)}</Sealed></td>
                  <td data-label="Entry" className="num">{formatPrice(p.entryPrice)}</td>
                  <td data-label="Collateral" className="num"><Sealed handle={p.collateral as Hex}>{(v: bigint) => formatUsd(v)}</Sealed></td>
                  <td data-label="PnL" className="num"><Pnl position={p} /></td>
                  <td data-label="Equity" className="num"><Sealed handle={p.equity as Hex}>{(v: bigint) => formatUsd(v)}</Sealed></td>
                  <td data-label="Maintenance" className="num"><Sealed handle={p.maintenanceMargin as Hex}>{(v: bigint) => formatUsd(v)}</Sealed></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {positions && positions.length > 0 && <p className="hint">PnL and equity are as of each position’s last encrypted margin check. Open a position to recalculate it.</p>}
      </section>
      <Funds />
    </>
  );
}
