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

/** The least BNB testnet accepts. Public nodes sometimes suggest zero, and a transaction priced at zero never lands. */
const MIN_GAS_PRICE = 100_000_000n;

/** Price and nonce for the next transaction. One that is stuck blocks every later one, so it is replaced at twice the price. */
export async function gasFor(client: Pick<PublicClient, 'getGasPrice' | 'getTransactionCount'>, address: Address) {
  const [suggested, nonce, pending] = await Promise.all([
    client.getGasPrice(),
    client.getTransactionCount({ address }),
    client.getTransactionCount({ address, blockTag: 'pending' }),
  ]);
  const price = suggested > MIN_GAS_PRICE ? suggested : MIN_GAS_PRICE;
  return { nonce, gasPrice: pending > nonce ? price * 2n : price };
}

type Read = Pick<PublicClient, 'getBlock' | 'multicall' | 'readContract'>;

/**
 * Everything that is due, most urgent first. Each task is open to anyone, so the keeper needs no role.
 * Prices are read only for markets that are trading or still need a settlement price.
 */
export async function dueTasks(client: Read, clearinghouse: Address) {
  const house = { address: clearinghouse, abi: clearinghouseAbi } as const;
  const oracleAt = (address: Address) => ({ address, abi: oracleAbi }) as const;
  const [{ timestamp: now }, marketCount, positionCount] = await Promise.all([
    client.getBlock(),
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
  const live = [...new Set([...markets.filter((m) => now < m.expiry), ...awaiting].map((m) => m.params.oracle))];
  const latest = await client.multicall({
    allowFailure: false,
    contracts: live.map((address) => ({ ...oracleAt(address), functionName: 'recentRounds', args: [1n] }) as const),
  });
  const prices = live
    .map((address, i) => ({ address, updatedAt: latest[i][0].updatedAt }))
    .filter(
      ({ address, updatedAt }) => now - updatedAt >= PRICE_EVERY || awaiting.some((m) => m.params.oracle === address && updatedAt < m.expiry),
    )
    .sort((a, b) => Number(a.updatedAt - b.updatedAt));
  // The history is only needed to find a settlement price.
  const settlements = await Promise.all(
    awaiting.map(async (market) => {
      const oracle = oracleAt(market.params.oracle);
      const [rounds, latestId] = await Promise.all([
        client.readContract({ ...oracle, functionName: 'recentRounds', args: [240n] }),
        client.readContract({ ...oracle, functionName: 'latestRoundId' }),
      ]);
      const index = rounds.findIndex((round) => round.updatedAt >= market.expiry);
      const roundId = latestId - BigInt(rounds.length) + 1n + BigInt(index);
      return index < 0 ? [] : [{ ...house, functionName: 'fixSettlementPrice', args: [market.id, roundId] } as const];
    }),
  );
  const open = positions.map((position, i) => ({ id: BigInt(i + 1), ...position }));

  return [
    ...prices.map(({ address }) => ({ ...oracleAt(address), functionName: 'advanceSimulation', args: [] }) as const),
    ...settlements.flat(),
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
