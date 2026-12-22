import { QueryClient } from '@tanstack/react-query';
import { createConfig as createZamaConfig } from '@zama-fhe/react-sdk/wagmi';
import { cleartext, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet, hardhat as zamaHardhat } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import { parseAbi, type Address } from 'viem';
import { createConfig, http, injected } from 'wagmi';
import { bscTestnet, hardhat } from 'wagmi/chains';

import deployments from './deployments.json';

export type Deployment = {
  clearinghouse: Address;
  oracle: Address;
  collateralToken: Address;
  underlyingToken: Address;
  deployer: Address;
  startBlock: number;
};

/** `VITE_CHAIN=local` targets a Hardhat node with the cleartext FHEVM stack. For development only. */
export const isLocal = import.meta.env.VITE_CHAIN === 'local';
export const chain = isLocal ? hardhat : bscTestnet;
const rpcUrl = isLocal
  ? 'http://127.0.0.1:8545'
  : (import.meta.env.VITE_BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com');

export const deployment: Deployment | undefined = isLocal
  ? JSON.parse(import.meta.env.VITE_LOCAL_DEPLOYMENT)
  : (deployments as Partial<Record<string, Deployment>>)['97'];

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: [injected()],
  transports: { [bscTestnet.id]: http(rpcUrl), [hardhat.id]: http(rpcUrl) },
});

const zamaChain = isLocal
  ? {
      ...zamaHardhat,
      network: rpcUrl,
      // The v0.14 local stack uses a different gateway identity from the SDK's v0.13 preset.
      gatewayChainId: 100_733_346_448_153,
      verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297' as Address,
      verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721' as Address,
    }
  : { ...zamaBscTestnet, network: rpcUrl };

export const zamaConfig = createZamaConfig({
  chains: [zamaChain],
  wagmiConfig,
  relayers: { [zamaChain.id]: isLocal ? cleartext() : web() },
  // Decryption keys and permits live in memory and disappear with the tab.
  storage: memoryStorage,
  telemetry: 'off',
} as unknown as Parameters<typeof createZamaConfig>[0]);

export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchInterval: 15_000, staleTime: 5_000, retry: 2 } },
});

export const usdcAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
  'function mint(address, uint256)',
  'function approve(address, uint256) returns (bool)',
]);
export const tokenAbi = parseAbi([
  'function confidentialBalanceOf(address) view returns (bytes32)',
  'function wrap(address, uint256)',
  'function confidentialTransferAndCall(address to, bytes32 amount, bytes inputProof, bytes data) returns (bytes32)',
]);

/** Zama's published host contracts on BNB testnet. */
export const zamaContracts: [string, Address][] = [
  ['ACL', zamaBscTestnet.aclContractAddress as Address],
  ['FHEVM executor', '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08'],
  ['KMS verifier', zamaBscTestnet.kmsContractAddress as Address],
  ['Input verifier', zamaBscTestnet.inputVerifierContractAddress as Address],
];

const explorer = 'https://testnet.bscscan.com';
export const explorerUrl = (kind: 'tx' | 'address', value: string) => (isLocal ? undefined : `${explorer}/${kind}/${value}`);
