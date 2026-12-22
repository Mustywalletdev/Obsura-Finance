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
export const FLOOR_PRICE = 1_000_000;
export const CAP_PRICE = 5_000_000;
/** Backs about 769,000 GPU hours of longs opened at $2.40, against a 5,000-hour position limit. */
export const POOL_FUNDING = 2_000_000n * USD;
export const ORACLE_DESCRIPTION = 'Simulated NVIDIA H100 rental benchmark, USD per GPU hour';

const TERMS = {
  resource: 'NVIDIA H100',
  unit: 'GPU hour',
  quoteCurrency: 'USD',
  maxPriceAge: 6n * 3600n,
  maxQuantity: 5_000,
  initialMarginBps: 2_000,
  maintenanceMarginBps: 1_000,
  feeBps: 5,
  liquidationFeeBps: 100,
};

export const marketTerms = (oracle: Address) => [
  { ...TERMS, oracle, duration: 30n * 86_400n },
  // Same contract with a one-hour life, so the full lifecycle can be completed in one sitting.
  { ...TERMS, oracle, duration: 3_600n },
];

/** Thirty days of simulated history at 12-hour steps, ending at $2.40. Deterministic. */
export function simulatedHistory(now: bigint) {
  const points = 60;
  let state = 20_260_101;
  const walk: number[] = [0];
  for (let i = 1; i < points; i++) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    walk.push(walk[i - 1] * 0.94 + (state / 0x7fffffff - 0.5) * 0.045);
  }
  const end = walk[points - 1];
  return walk.map((value, i) => ({
    price: Math.round(2_400_000 * (1 + (value - end) + 0.05 * (1 - i / (points - 1)))),
    updatedAt: now - BigInt((points - 1 - i) * 43_200) - 60n,
  }));
}
