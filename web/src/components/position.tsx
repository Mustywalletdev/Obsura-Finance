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

export function Pnl({ position }: { position: Position }) {
  const { get } = useReveal();
  const profit = get(position.pnlIsProfit as Hex);
  return <Sealed handle={position.pnl as Hex}>{(v: bigint) => <SignedUsd value={profit ? v : -v} />}</Sealed>;
}

/** Public status, refined by the private outcome once the owner has decrypted it. */
export function Status({ position }: { position: Position }) {
  const { get } = useReveal();
  if (get(position.accepted as Hex) === false) return <>Not accepted</>;
  if (get(position.liquidated as Hex) === true) return <>Liquidated</>;
  return <>{POSITION_STATUS[position.status]}</>;
}
