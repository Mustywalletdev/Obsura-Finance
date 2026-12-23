import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Hex } from 'viem';

import { house, POSITION_STATUS, type Position } from '../chain';
import { formatSignedUsd } from '../format';
import { useReveal } from '../reveal';
import { Sealed } from './ui';

export const positionHandles = (p: Position) =>
  (
    [
      p.accepted,
      p.isLong,
      p.quantity,
      p.notional,
      p.collateral,
      p.fee,
      p.pnlIsProfit,
      p.pnl,
      p.equity,
      p.maintenanceMargin,
      p.liquidated,
      p.payout,
    ] as Hex[]
  ).map((handle) => ({ handle, contract: house.address }));

export function SignedUsd({ value }: { value: bigint }) {
  if (value === 0n) return <>{formatSignedUsd(value)}</>;
  const Icon = value > 0n ? ArrowUp : ArrowDown;
  return (
    <span className={value > 0n ? 'gain' : 'loss'}>
      <Icon aria-hidden="true" size="0.85em" strokeWidth={2.5} /> {formatSignedUsd(value)}
    </span>
  );
}

/**
 * Signed PnL, or undefined until it is decrypted. Removing collateral revalues the equity of an open position but not
 * its stored PnL, so an open position's PnL is what its equity holds beyond its collateral.
 */
export function pnlOf(position: Position, get: ReturnType<typeof useReveal>['get']): bigint | undefined {
  const [pnl, equity, collateral] = [position.pnl, position.equity, position.collateral].map((h) => get(h as Hex) as bigint | undefined);
  const profit = get(position.pnlIsProfit as Hex);
  if (pnl === undefined || equity === undefined || collateral === undefined || profit === undefined) return undefined;
  const open = position.status === 3 || position.status === 4;
  return open && equity > 0n ? equity - collateral : profit ? pnl : -pnl;
}

export function Pnl({ position }: { position: Position }) {
  const { get } = useReveal();
  const pnl = pnlOf(position, get);
  if (pnl === undefined) return <Sealed handle={undefined} />;
  return (
    <span className="revealed">
      <SignedUsd value={pnl} />
    </span>
  );
}

/** Public status, refined by the private outcome once the owner has decrypted it. */
export function Status({ position }: { position: Position }) {
  const { get } = useReveal();
  if (get(position.accepted as Hex) === false) return <>Not accepted</>;
  if (get(position.liquidated as Hex) === true) return <>Liquidated</>;
  return <>{POSITION_STATUS[position.status]}</>;
}
