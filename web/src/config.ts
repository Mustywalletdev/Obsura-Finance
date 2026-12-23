import { QueryClient } from '@tanstack/react-query';
import { parseAbi, type Address } from 'viem';
import { createConfig, fallback, http, injected } from 'wagmi';
import { bscTestnet, hardhat } from 'wagmi/chains';

import deployments from './deployments.json';

export type Deployment = {
  clearinghouse: Address;
  /** Price contract of each resource, in the order the app lists them. */
  oracles: Record<string, Address>;
  collateralToken: Address;
  underlyingToken: Address;
  deployer: Address;
  startBlock: number;
};

/** `VITE_CHAIN=local` targets a Hardhat node with the cleartext FHEVM stack. For development only. */
export const isLocal = import.meta.env.VITE_CHAIN === 'local';
export const chain = isLocal ? hardhat : bscTestnet;
export const rpcUrl = isLocal
  ? 'http://127.0.0.1:8545'
  : (import.meta.env.VITE_BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com');

export const deployment: Deployment | undefined = isLocal
  ? JSON.parse(import.meta.env.VITE_LOCAL_DEPLOYMENT)
  : (deployments as Partial<Record<string, Deployment>>)['97'];

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: [injected()],
  // Reads made in the same tick travel as one request.
  transports: {
    [bscTestnet.id]: fallback([http(rpcUrl, { batch: true }), http('https://bsc-testnet.bnbchain.org', { batch: true })]),
    [hardhat.id]: http(rpcUrl, { batch: true }),
  },
});

/** Loads the encryption SDK on demand. It is most of the app's weight and reading the market does not need it. */
export const loadSdk = () => import('./zama').then((module) => module.sdk);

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

/** Zama's list of who may use each encrypted value. The local address is the one `hardhat node` deploys. */
export const acl = {
  address: isLocal ? '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D' : '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
  abi: parseAbi([
    'function persistAllowed(bytes32 handle, address account) view returns (bool)',
    'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
  ]),
} as const;

/** Zama's published host contracts on BNB testnet. */
export const zamaContracts: [string, Address][] = [
  ['ACL', '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36'],
  ['FHEVM executor', '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08'],
  ['KMS verifier', '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB'],
  ['Input verifier', '0xDd378841F0125656b97818d9d371e1027Df4c424'],
];

const explorer = 'https://testnet.bscscan.com';
export const explorerUrl = (kind: 'tx' | 'address', value: string) => (isLocal ? undefined : `${explorer}/${kind}/${value}`);
