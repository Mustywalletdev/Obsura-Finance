import { createConfig } from '@zama-fhe/react-sdk/wagmi';
import { cleartext, memoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet, hardhat } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import type { Address } from 'viem';

import { isLocal, rpcUrl, wagmiConfig } from './config';

const chain = isLocal
  ? {
      ...hardhat,
      network: rpcUrl,
      // The v0.14 local stack uses a different gateway identity from the SDK's v0.13 preset.
      gatewayChainId: 100_733_346_448_153,
      verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297' as Address,
      verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721' as Address,
    }
  : { ...bscTestnet, network: rpcUrl };

/** One SDK for the tab. It follows the connected wallet through the wagmi config. */
export const sdk = new ZamaSDK(
  createConfig({
    chains: [chain],
    wagmiConfig,
    relayers: { [chain.id]: isLocal ? cleartext() : web() },
    // Decryption keys and permits live in memory and disappear with the tab.
    storage: memoryStorage,
    telemetry: 'off',
  } as unknown as Parameters<typeof createConfig>[0]),
);
