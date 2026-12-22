import type { Address, PublicClient } from 'viem';

import { clearinghouseAbi, oracleAbi } from '../web/src/abi.js';

const HOUR = 3_600n;
/**
 * The contracts stop trading on a price older than six hours, so this leaves two hours for missed runs. A step moves
 * the price by up to 3%. More steps a day would swing it further than real GPU rental prices do.
 */
const PRICE_EVERY = 4n * HOUR;
/** Every open position is checked on the same schedule, so a check says nothing about its margin. */
const MARGIN_EVERY = 24n * HOUR;
/** Leaves traders a day to settle for themselves first. */
const SETTLE_AFTER = 24n * HOUR;

const ACTIVE = 3;
const MATURED = 4;

type Read = Pick<PublicClient, 'getBlock' | 'multicall' | 'readContract'>;

/** Everything that is due, most urgent first. Each task is open to anyone, so the keeper needs no role. */
export async function dueTasks(client: Read, contracts: { clearinghouse: Address; oracle: Address }) {
  const house = { address: contracts.clearinghouse, abi: clearinghouseAbi } as const;
  const oracle = { address: contracts.oracle, abi: oracleAbi } as const;
  const [{ timestamp: now }, latestId, [latest], marketCount, positionCount] = await Promise.all([
    client.getBlock(),
    client.readContract({ ...oracle, functionName: 'latestRoundId' }),
    client.readContract({ ...oracle, functionName: 'recentRounds', args: [1n] }),
    client.readContract({ ...house, functionName: 'marketCount' }),
    client.readContract({ ...house, functionName: 'positionCount' }),
  ]);
  const ids = (count: bigint) => Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
  const [markets, positions] = await Promise.all([
    client.multicall({
      allowFailure: false,
      contracts: ids(marketCount).map((id) => ({ ...house, functionName: 'getMarket', args: [id] }) as const),
    }),
    client.multicall({
      allowFailure: false,
      contracts: ids(positionCount).map((id) => ({ ...house, functionName: 'getPosition', args: [id] }) as const),
    }),
  ]);

  const awaiting = markets.map((market, i) => ({ id: BigInt(i + 1), ...market })).filter((m) => now >= m.expiry && m.settlementPrice === 0);
  // The history is only needed to find a settlement price.
  const rounds = awaiting.length ? await client.readContract({ ...oracle, functionName: 'recentRounds', args: [240n] }) : [];
  const firstId = latestId - BigInt(rounds.length) + 1n;
  const open = positions.map((position, i) => ({ id: BigInt(i + 1), ...position }));

  const priceDue = now - latest.updatedAt >= PRICE_EVERY || awaiting.some((m) => latest.updatedAt < m.expiry);
  return [
    ...(priceDue ? [{ ...oracle, functionName: 'advanceSimulation', args: [] } as const] : []),
    ...awaiting.flatMap((market) => {
      const index = rounds.findIndex((round) => round.updatedAt >= market.expiry);
      return index < 0 ? [] : [{ ...house, functionName: 'fixSettlementPrice', args: [market.id, firstId + BigInt(index)] } as const];
    }),
    ...open
      .filter((p) => p.status === ACTIVE && now - p.lastRiskAt >= MARGIN_EVERY)
      .sort((a, b) => Number(a.lastRiskAt - b.lastRiskAt))
      .map((p) => ({ ...house, functionName: 'checkMargin', args: [p.id] }) as const),
    ...open
      .filter((p) => {
        const market = markets[Number(p.marketId) - 1];
        return p.status === MATURED && market.settlementPrice > 0 && now >= market.expiry + SETTLE_AFTER;
      })
      .map((p) => ({ ...house, functionName: 'settlePosition', args: [p.id] }) as const),
  ];
}
