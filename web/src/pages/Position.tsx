import { ArrowLeft, EyeOff, Info, LockOpen } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import type { Hex } from 'viem';
import { useAccount } from 'wagmi';

import {
  house,
  POSITION_STATUS,
  sameAddress,
  useAction,
  useActivity,
  useMarkets,
  useNow,
  useOperator,
  usePosition,
  usePrices,
  type Market,
} from '../chain';
import { Pnl, positionHandles, Status } from '../components/position';
import { ActionStatus, Address, AmountForm, FieldError, LoadError, PageSkeleton, Rows, Sealed } from '../components/ui';
import { formatDateTime, formatPrice, formatQuantity, formatUsd, parseUsd } from '../format';
import { useReveal } from '../reveal';
import { shortName, units } from '../series';
import { liquidationPrice, maintenanceMargin } from '../terms';

const STAGES = POSITION_STATUS.slice(1, 6);
const CLOSED_STAGES = [...POSITION_STATUS.slice(1, 4), 'Closed'];
const usd = (v: bigint) => formatUsd(v);
const amountProblem = (text: string) => (parseUsd(text) ? undefined : 'Enter an amount above zero, such as 100.00.');

const Back = () => (
  <a className="back" href="#/portfolio">
    <ArrowLeft aria-hidden="true" />
    Portfolio
  </a>
);

/** Equity against the maintenance margin that would close the position. */
function MarginMeter({ equity, maintenance }: { equity: bigint; maintenance: bigint }) {
  if (maintenance === 0n) return null;
  const ratio = Number(equity) / Number(maintenance);
  const scale = Math.max(3, ratio * 1.15);
  return (
    <div className="meter">
      <div className="meter-track" aria-hidden="true">
        <div className="meter-fill" style={{ width: `${(ratio / scale) * 100}%` }} />
        <div className="meter-mark" style={{ left: `${(1 / scale) * 100}%` }} />
      </div>
      <p className="small">
        Equity is <strong>{ratio.toFixed(1)} times</strong> the maintenance margin. The position closes below 1.
      </p>
    </div>
  );
}

function ClosePosition({ id, market, now }: { id: bigint; market: Market; now: number }) {
  const [open, setOpen] = useState(false);
  const { data: prices, refetch } = usePrices();
  const last = prices?.[market.params.resource];
  const close = useAction(({ send }) => send(house, 'closePosition', [id, last!.price]), {
    success: 'Position closed. Its equity is in your trading balance.',
  });
  const stale = last && now - last.at > Number(market.params.maxPriceAge);
  return (
    <div>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (next) void refetch(); // the contract refuses any price but the latest
          setOpen(next);
        }}
      >
        <Dialog.Trigger className="button button-quiet" disabled={!last || stale || close.busy}>
          Close position
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title asChild>
              <h2>Close at {last && formatPrice(last.price)}?</h2>
            </Dialog.Title>
            <Dialog.Description className="muted">
              The whole position closes at the current price, and what is left moves to your trading balance. This can’t be undone. Anyone
              can see that you closed and at what price, but not the size or your result.
            </Dialog.Description>
            <div className="row">
              <button
                className="button"
                onClick={() => {
                  setOpen(false);
                  close.run();
                }}
              >
                Close position
              </button>
              <Dialog.Close className="button button-quiet">Keep it open</Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <p className="hint">
        {stale
          ? 'The price is too old to close at. Advance it on the Market page first.'
          : `Ends it now${last ? ` at ${formatPrice(last.price)}` : ''}, without waiting for expiry. There is no closing fee.`}
      </p>
      <ActionStatus action={close} />
    </div>
  );
}

export default function PositionPage({ id }: { id: bigint }) {
  const { address } = useAccount();
  const positionQuery = usePosition(id);
  const marketsQuery = useMarkets();
  const { data: operator } = useOperator();
  const { data: activity, error: activityError } = useActivity(id);
  const { get, reveal, hide, any, busy, error } = useReveal();
  const now = useNow();
  const [add, setAdd] = useState('');
  const [remove, setRemove] = useState('');

  const updated = 'Position updated. Decrypt it again to see the new values.';
  const check = useAction(({ send }) => send(house, 'checkMargin', [id]), { success: updated });
  const settle = useAction(({ send }) => send(house, 'settlePosition', [id]), {
    success: 'Position settled. The payout is in its owner’s trading balance.',
  });
  const change =
    (functionName: string, text: string) =>
    async ({ encrypt, send }: Parameters<Parameters<typeof useAction>[0]>[0]) => {
      const { handles, proof } = await encrypt(house.address, [{ value: parseUsd(text)!, type: 'euint64' }]);
      await send(house, functionName, [id, handles[0], proof]);
    };
  const addAction = useAction(change('addCollateral', add), { success: updated, onDone: () => setAdd('') });
  const removeAction = useAction(change('removeCollateral', remove), { success: updated, onDone: () => setRemove('') });

  if (operator && (id < 1n || id > BigInt(operator.positions))) {
    return (
      <section className="card empty">
        <h1>No position #{id.toString()}</h1>
        <p>{operator.positions === 0 ? 'No positions have been opened yet.' : `Positions are numbered 1 to ${operator.positions}.`}</p>
        <a className="button" href="#/portfolio">
          Go to your portfolio
        </a>
      </section>
    );
  }
  const p = positionQuery.data;
  const market = marketsQuery.data?.find((m) => m.id === p?.marketId);
  if (!p || !market) {
    if (positionQuery.isError || marketsQuery.isError)
      return (
        <LoadError
          what="this position"
          retry={() => {
            void positionQuery.refetch();
            void marketsQuery.refetch();
          }}
        />
      );
    return <PageSkeleton blocks={[8, 3, 22]} />;
  }

  const mine = sameAddress(address, p.trader);
  const closedEarly = p.status === 6;
  const settled = p.status === 5 || closedEarly;
  const stage = p.status === 3 && now >= Number(market.expiry) ? 4 : p.status;
  const [quantity, collateral, isLong, equity] = [p.quantity, p.collateral, p.isLong, p.equity].map((h) => get(h as Hex));
  // Worked out at the price shown beside it. The stored value is not updated when collateral is removed.
  const maintenance =
    !settled && typeof quantity === 'bigint' ? maintenanceMargin(market.params, quantity, BigInt(p.lastRiskPrice)) : undefined;
  const closed = get(p.accepted as Hex) === false || get(p.liquidated as Hex) === true;
  const liquidation =
    !settled && !closed && typeof quantity === 'bigint' && typeof collateral === 'bigint' && isLong !== undefined
      ? liquidationPrice(market.params, isLong ? 'long' : 'short', quantity, BigInt(p.entryPrice), collateral)
      : undefined;

  return (
    <>
      <header className="page-head">
        <div>
          <Back />
          <h1>
            {shortName(market.params.resource)} position #{id.toString()}
          </h1>
          <p className="lede">
            <Status position={p} />. Opened {formatDateTime(p.openedAt)} by {mine ? 'you' : <Address value={p.trader} />}.
          </p>
        </div>
        {mine && (
          <div className="row">
            {any && (
              <button className="button button-quiet" onClick={hide}>
                <EyeOff aria-hidden="true" />
                Hide values
              </button>
            )}
            <button className="button" disabled={busy} onClick={() => reveal(positionHandles(p))}>
              <LockOpen aria-hidden="true" />
              {busy ? 'Decrypting…' : 'Decrypt position'}
            </button>
          </div>
        )}
      </header>
      {!mine && (
        <div className="notice">
          <Info aria-hidden="true" />
          <div>
            <p>This position belongs to another wallet. You can see that it exists, but only its owner can decrypt its values.</p>
            {address && (
              <button className="link" disabled={busy} onClick={() => reveal(positionHandles(p))}>
                {busy ? 'Asking the network…' : 'Try to decrypt it anyway'}
              </button>
            )}
          </div>
        </div>
      )}
      {error && <FieldError>{error}</FieldError>}
      {get(p.accepted as Hex) === false && (
        <div className="notice">
          <Info aria-hidden="true" />
          <p>
            This order was not accepted, and no money moved. It failed a check on margin, balance, size or pool capacity. Check your trading
            balance, then try a smaller order.
          </p>
        </div>
      )}

      <ol className="lifecycle" aria-label="Position stages">
        {(closedEarly ? CLOSED_STAGES : STAGES).map((name, i) => (
          <li
            key={name}
            className={i + 1 < stage || settled ? 'past' : i + 1 === stage ? 'current' : ''}
            aria-current={i + 1 === stage ? 'step' : undefined}
          >
            <span>{name}</span>
          </li>
        ))}
      </ol>

      <div className="grid grid-half">
        <section className="card" aria-labelledby="risk-title">
          <div className="card-head">
            <h2 id="risk-title">{settled ? 'Result' : 'PnL and margin'}</h2>
            <span className="muted small">
              At {formatPrice(p.lastRiskPrice)}, {formatDateTime(p.lastRiskAt)}
            </span>
          </div>
          <p className="figure">
            <Pnl position={p} />
          </p>
          <p className="hint">{settled ? 'Realised PnL' : 'Unrealised PnL'}</p>
          <Rows
            rows={[
              ['Collateral', <Sealed handle={p.collateral as Hex}>{usd}</Sealed>],
              ['Equity', <Sealed handle={p.equity as Hex}>{usd}</Sealed>],
              ['Maintenance margin', <Sealed handle={p.maintenanceMargin as Hex}>{(v: bigint) => usd(maintenance ?? v)}</Sealed>],
              ...(liquidation ? [['Estimated liquidation price', formatPrice(liquidation)] as [string, string]] : []),
              ['Liquidated', <Sealed handle={p.liquidated as Hex}>{(v: boolean) => (v ? 'Yes' : 'No')}</Sealed>],
            ]}
          />
          {!settled && typeof equity === 'bigint' && maintenance !== undefined && <MarginMeter equity={equity} maintenance={maintenance} />}
          <div className="stack" style={{ marginTop: 'var(--s5)' }}>
            {stage === 3 && (
              <div>
                <button className="button button-quiet" onClick={check.run} disabled={check.busy || !address}>
                  Update at current price
                </button>
                <p className="hint">
                  This also checks margin. If equity is below maintenance the position closes, and only its owner can tell.
                </p>
                <ActionStatus action={check} />
              </div>
            )}
            {stage === 3 && mine && !closed && <ClosePosition id={id} market={market} now={now} />}
            {stage === 4 && (
              <div>
                <button className="button" onClick={settle.run} disabled={settle.busy || !market.settlementPrice || !address}>
                  Settle position
                </button>
                {!market.settlementPrice && (
                  <p className="hint">
                    This series has no settlement price yet. <a href="#/">Fix it on the Market page</a> first.
                  </p>
                )}
                <ActionStatus action={settle} />
              </div>
            )}
            {!address && !settled && <p className="hint">Connect a wallet to do this.</p>}
            {settled && mine && (
              <div>
                <a className="button" href="#/funds/withdraw">
                  Withdraw funds
                </a>
              </div>
            )}
          </div>
        </section>
        <section className="card" aria-labelledby="position-title">
          <div className="card-head">
            <h2 id="position-title">Position</h2>
          </div>
          <Rows
            rows={[
              ['Direction', <Sealed handle={p.isLong as Hex}>{(v: boolean) => (v ? 'Long' : 'Short')}</Sealed>],
              [
                'Quantity',
                <Sealed handle={p.quantity as Hex}>{(v: bigint) => `${formatQuantity(v)} ${units(market.params.unit)}`}</Sealed>,
              ],
              ['Value at entry', <Sealed handle={p.notional as Hex}>{usd}</Sealed>],
              ['Entry price', formatPrice(p.entryPrice)],
              closedEarly ? ['Closed', formatDateTime(p.lastRiskAt)] : ['Expires', formatDateTime(market.expiry)],
              closedEarly
                ? ['Closing price', formatPrice(p.lastRiskPrice)]
                : ['Settlement price', market.settlementPrice ? formatPrice(market.settlementPrice) : 'Not fixed yet'],
              ['Opening fee', <Sealed handle={p.fee as Hex}>{usd}</Sealed>],
              ['Paid out', <Sealed handle={p.payout as Hex}>{usd}</Sealed>],
            ]}
          />
        </section>
      </div>

      {mine && stage === 3 && !closed && (
        <section className="card" aria-labelledby="collateral-title">
          <div className="card-head">
            <h2 id="collateral-title">Change collateral</h2>
          </div>
          <div className="grid grid-half">
            <AmountForm
              label="Add collateral"
              submit="Add"
              value={add}
              onChange={setAdd}
              action={addAction}
              problem={amountProblem(add)}
              hint="Comes from your trading balance. If you don’t have enough, nothing moves."
            />
            <AmountForm
              label="Remove collateral"
              submit="Remove"
              value={remove}
              onChange={setRemove}
              action={removeAction}
              problem={amountProblem(remove)}
              hint="If this would leave less than the initial margin, nothing moves."
            />
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="history-title">
        <div className="card-head">
          <h2 id="history-title">History</h2>
          {mine && activity && (
            <button
              className="link"
              disabled={busy}
              onClick={() =>
                reveal(
                  activity.flatMap((log) =>
                    log.eventName === 'CollateralAdded' || log.eventName === 'CollateralRemoved'
                      ? [{ handle: log.args.amount as Hex, contract: house.address }]
                      : [],
                  ),
                )
              }
            >
              Decrypt amounts
            </button>
          )}
        </div>
        {activityError ? (
          <p className="muted">
            This network connection no longer has the history for this position. You can still find its transactions on BscScan.
          </p>
        ) : !activity ? (
          <span className="skeleton" style={{ height: '10rem' }} />
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="History table">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Event</th>
                  <th className="num">Amount</th>
                  <th className="num">Block</th>
                  <th className="num">Transaction</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((log) => (
                  <tr key={`${log.transactionHash}-${log.logIndex}`}>
                    <td>
                      {log.eventName === 'PositionStatusChanged'
                        ? POSITION_STATUS[log.args.status]
                        : log.eventName === 'CollateralAdded'
                          ? 'Collateral added'
                          : log.eventName === 'CollateralRemoved'
                            ? 'Collateral removed'
                            : log.eventName === 'MarginChecked'
                              ? `Margin check at ${formatPrice(log.args.price)}`
                              : log.eventName}
                    </td>
                    <td className="num">
                      {(log.eventName === 'CollateralAdded' || log.eventName === 'CollateralRemoved') && (
                        <Sealed handle={log.args.amount as Hex}>{usd}</Sealed>
                      )}
                    </td>
                    <td className="num">{log.blockNumber.toString()}</td>
                    <td className="num">
                      <Address value={log.transactionHash} kind="tx" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
