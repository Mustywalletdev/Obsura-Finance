import { useState } from 'react';
import type { Hex } from 'viem';
import { useAccount } from 'wagmi';

import { house, POSITION_STATUS, useAction, useActivity, useMarkets, useNow, usePosition } from '../chain';
import { ActionStatus, Address, AmountForm, Rows, Sealed } from '../components/ui';
import { formatDateTime, formatPrice, formatQuantity, formatUsd, parseUsd } from '../format';
import { useReveal } from '../reveal';
import { liquidationPrice } from '../terms';
import { Pnl, positionHandles, Status } from './Portfolio';

const STAGES = POSITION_STATUS.slice(1);
const usd = (v: bigint) => formatUsd(v);

export function PositionPage({ id }: { id: bigint }) {
  const { address } = useAccount();
  const { data: p, error: missing } = usePosition(id);
  const { data: markets } = useMarkets();
  const { data: activity, error: activityError } = useActivity(id);
  const { get, reveal, hide, any, busy, error } = useReveal();
  const now = useNow();
  const [add, setAdd] = useState('');
  const [remove, setRemove] = useState('');

  const check = useAction(({ send }) => send(house, 'checkMargin', [id]));
  const settle = useAction(({ send }) => send(house, 'settlePosition', [id]));
  const change = (functionName: string, text: string) => async ({ encrypt, send }: Parameters<Parameters<typeof useAction>[0]>[0]) => {
    const { handles, proof } = await encrypt(house.address, [{ value: parseUsd(text)!, type: 'euint64' }]);
    await send(house, functionName, [id, handles[0], proof]);
  };
  const addAction = useAction(change('addCollateral', add), () => setAdd(''));
  const removeAction = useAction(change('removeCollateral', remove), () => setRemove(''));

  if (missing) return <header className="page-head"><h1>Position not found</h1><p className="lede"><a href="#/portfolio">Back to portfolio</a></p></header>;
  const market = markets?.find((m) => m.id === p?.marketId);
  if (!p || !market) return <p className="loading">Reading the position…</p>;

  const mine = address?.toLowerCase() === p.trader.toLowerCase();
  const expired = now >= Number(market.expiry);
  const settled = p.status === 5;
  const stage = p.status === 3 && expired ? 4 : p.status;
  const [quantity, collateral, isLong] = [p.quantity, p.collateral, p.isLong].map((h) => get(h as Hex));
  const liquidation = !settled && typeof quantity === 'bigint' && typeof collateral === 'bigint' && isLong !== undefined
    ? liquidationPrice(market.params, isLong ? 'long' : 'short', quantity, BigInt(p.entryPrice), collateral) : undefined;
  const amountProblem = (text: string) => (parseUsd(text) ? undefined : 'Enter an amount above zero, with at most 6 decimals.');

  return (
    <>
      <header className="page-head page-head-row">
        <div>
          <p className="crumb"><a href="#/portfolio">Portfolio</a></p>
          <h1>H100 position #{id.toString()}</h1>
          <p className="lede">Opened {formatDateTime(p.openedAt)} by <Address value={p.trader} />{mine && ' (you)'}. <Status position={p} />.</p>
        </div>
        <div className="button-row">
          {any && <button className="button button-secondary" onClick={hide}>Hide values</button>}
          <button className="button" disabled={busy || !address} onClick={() => reveal(positionHandles(p))}>{busy ? 'Decrypting…' : 'Decrypt this position'}</button>
        </div>
      </header>
      {!mine && <p className="notice">This position belongs to another wallet. You can see that it exists, but the network will refuse to decrypt its values for you.</p>}
      {error && <p className="field-error">{error}</p>}
      {get(p.accepted as Hex) === false && (
        <p className="notice">This order was voided. It failed an encrypted check on margin, balance, size or pool capacity, and no money moved.</p>
      )}

      <ol className="lifecycle" aria-label="Position lifecycle">
        {STAGES.map((name, i) => (
          <li key={name} className={i + 1 < stage || settled ? 'past' : i + 1 === stage ? 'current' : ''} aria-current={i + 1 === stage ? 'step' : undefined}>{name}</li>
        ))}
      </ol>

      <div className="split split-even">
        <section>
          <h2>Position</h2>
          <Rows rows={[
            ['Direction', <Sealed handle={p.isLong as Hex}>{(v: boolean) => (v ? 'Long' : 'Short')}</Sealed>],
            ['Quantity', <Sealed handle={p.quantity as Hex}>{(v: bigint) => `${formatQuantity(v)} GPU hours`}</Sealed>],
            ['Notional at entry', <Sealed handle={p.notional as Hex}>{usd}</Sealed>],
            ['Entry benchmark', formatPrice(p.entryPrice)],
            ['Expiry', formatDateTime(market.expiry)],
            ['Settlement benchmark', market.settlementPrice ? formatPrice(market.settlementPrice) : 'Not fixed yet'],
            ['Opening fee', <Sealed handle={p.fee as Hex}>{usd}</Sealed>],
            ['Paid out', <Sealed handle={p.payout as Hex}>{usd}</Sealed>],
          ]} />
        </section>
        <section>
          <h2>{settled ? 'Result' : 'Risk'}</h2>
          <Rows rows={[
            [settled ? 'Realised PnL' : 'Unrealised PnL', <Pnl position={p} />],
            ['Collateral', <Sealed handle={p.collateral as Hex}>{usd}</Sealed>],
            ['Equity', <Sealed handle={p.equity as Hex}>{usd}</Sealed>],
            ['Maintenance margin', <Sealed handle={p.maintenanceMargin as Hex}>{usd}</Sealed>],
            ['Liquidated', <Sealed handle={p.liquidated as Hex}>{(v: boolean) => (v ? 'Yes' : 'No')}</Sealed>],
            ...(liquidation ? [['Estimated liquidation benchmark', formatPrice(liquidation)] as [string, string]] : []),
          ]} />
          <p className="hint">Computed under FHE at {formatPrice(p.lastRiskPrice)}, {formatDateTime(p.lastRiskAt)}.</p>
          {stage === 3 && (
            <>
              <button className="button button-secondary" onClick={check.run} disabled={check.busy || !address}>Recalculate at current benchmark</button>
              <p className="hint">Also enforces margin: if equity is below maintenance the position closes, and only its owner can tell.</p>
              <ActionStatus action={check} success="Recalculated. Decrypt again to read the new values." />
            </>
          )}
          {stage === 4 && (
            <>
              <button className="button" onClick={settle.run} disabled={settle.busy || !market.settlementPrice || !address}>Settle position</button>
              {!market.settlementPrice && <p className="hint">The settlement price must be fixed first, from the <a href="#/">market page</a>.</p>}
              <ActionStatus action={settle} />
            </>
          )}
          {settled && <p>Settled into the owner’s free balance. {mine && <a href="#/portfolio">Withdraw it from your portfolio.</a>}</p>}
        </section>
      </div>

      {mine && stage === 3 && (
        <section>
          <h2>Adjust collateral</h2>
          <div className="split split-even">
            <AmountForm label="Add collateral" submit="Add" value={add} onChange={setAdd} action={addAction} problem={amountProblem(add)}
              hint="Moves from your free balance. Nothing moves if the balance is short." success="Processed. Decrypt again to confirm." />
            <AmountForm label="Remove collateral" submit="Remove" value={remove} onChange={setRemove} action={removeAction} problem={amountProblem(remove)}
              hint="Nothing moves if equity would fall below initial margin." success="Processed. Decrypt again to confirm." />
          </div>
        </section>
      )}

      <section>
        <h2>History</h2>
        {activityError ? <p>This RPC no longer serves the blocks for this position. Its transactions are still on BscScan.</p>
        : !activity ? <p className="loading">Reading events…</p>
        : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Event</th><th className="num">Amount</th><th>Block</th><th>Transaction</th></tr></thead>
              <tbody>{activity.map((log) => (
                <tr key={`${log.transactionHash}-${log.logIndex}`}>
                  <td>{log.eventName === 'PositionStatusChanged' ? POSITION_STATUS[log.args.status]
                    : log.eventName === 'CollateralAdded' ? 'Collateral added'
                    : log.eventName === 'CollateralRemoved' ? 'Collateral removed'
                    : log.eventName === 'MarginChecked' ? `Margin check at ${formatPrice(log.args.price)}` : log.eventName}</td>
                  <td className="num">
                    {(log.eventName === 'CollateralAdded' || log.eventName === 'CollateralRemoved') && <Sealed handle={log.args.amount as Hex}>{usd}</Sealed>}
                  </td>
                  <td>{log.blockNumber.toString()}</td>
                  <td><Address value={log.transactionHash} kind="tx" /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {mine && activity && (
          <button className="link" disabled={busy} onClick={() => reveal(activity.flatMap((log) =>
            log.eventName === 'CollateralAdded' || log.eventName === 'CollateralRemoved' ? [{ handle: log.args.amount as Hex, contract: house.address }] : []))}>
            Decrypt collateral history
          </button>
        )}
      </section>
    </>
  );
}
