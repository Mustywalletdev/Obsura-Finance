import type { Address } from 'viem';

/** Zama's published BNB testnet deployment: github.com/zama-ai/protocol-registry, testnet.json. */
export const ZAMA_BSC_TESTNET = {
  usdc: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as Address,
  confidentialUsdc: '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address,
  wrapperRegistry: '0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43' as Address,
  hcuLimit: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E' as Address,
};

/**
 * Gateway identity of the v0.14 cleartext stack that `hardhat node` runs. The SDK's `hardhat` preset
 * still carries the v0.13 values. Copied from @fhevm/host-contracts-cleartext/ts/cleartext-config.
 */
export const LOCAL_CLEARTEXT_GATEWAY = {
  gatewayChainId: 100_733_346_448_153,
  verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297' as Address,
  verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721' as Address,
};

export const USD = 1_000_000n;
/** Backs every market. The largest position reserves $25,000 at most, on 5,000 hours of H200 at $3.50. */
export const POOL_FUNDING = 2_000_000n * USD;

/**
 * Every market, in the order the app shows them. All prices are simulated: `start` is a round number chosen for the
 * demo and not a quote from any index or provider. Prices have 6 decimals.
 */
export const RESOURCES = [
  { resource: 'NVIDIA H100', unit: 'GPU hour', start: 2_400_000, floor: 1_000_000, cap: 5_000_000, maxQuantity: 5_000, seed: 20_260_101 },
  { resource: 'NVIDIA H200', unit: 'GPU hour', start: 3_500_000, floor: 1_500_000, cap: 8_500_000, maxQuantity: 5_000, seed: 20_260_102 },
  { resource: 'NVIDIA B200', unit: 'GPU hour', start: 6_000_000, floor: 2_500_000, cap: 14_000_000, maxQuantity: 2_500, seed: 20_260_103 },
  { resource: 'NVIDIA A100', unit: 'GPU hour', start: 1_200_000, floor: 400_000, cap: 3_000_000, maxQuantity: 5_000, seed: 20_260_104 },
  { resource: 'AI tokens', unit: 'million tokens', start: 2_000_000, floor: 500_000, cap: 5_000_000, maxQuantity: 5_000, seed: 20_260_105 },
  { resource: 'US electricity', unit: 'MWh', start: 45_000_000, floor: 15_000_000, cap: 120_000_000, maxQuantity: 250, seed: 20_260_106 },
] as const;
export type Resource = (typeof RESOURCES)[number];
export const H100 = RESOURCES[0];

export const HOUR = 3_600n;
export const DAY = 24n * HOUR;

export const marketTerms = ({ resource, unit, maxQuantity }: Resource, oracle: Address, duration: bigint) => ({
  resource,
  unit,
  quoteCurrency: 'USD',
  oracle,
  duration,
  maxPriceAge: 6n * HOUR,
  maxQuantity,
  initialMarginBps: 2_000,
  maintenanceMarginBps: 1_000,
  feeBps: 5,
  liquidationFeeBps: 100,
});

/** Constructor arguments of a resource's price contract. `now` is the time of the deployment's first block. */
export const oracleArgs = (r: Resource, owner: Address, now: bigint) =>
  [owner, `Simulated ${r.resource} price, USD per ${r.unit}`, r.floor, r.cap, simulatedHistory(r, now)] as const;

/** Thirty days of simulated history at 12-hour steps, ending at the start price. Deterministic. */
export function simulatedHistory({ start, seed }: Resource, now: bigint) {
  const points = 60;
  let state: number = seed;
  const walk: number[] = [0];
  for (let i = 1; i < points; i++) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    walk.push(walk[i - 1] * 0.94 + (state / 0x7fffffff - 0.5) * 0.045);
  }
  const end = walk[points - 1];
  return walk.map((value, i) => ({
    price: Math.round(start * (1 + (value - end) + 0.05 * (1 - i / (points - 1)))),
    updatedAt: now - BigInt((points - 1 - i) * 43_200) - 60n,
  }));
}
