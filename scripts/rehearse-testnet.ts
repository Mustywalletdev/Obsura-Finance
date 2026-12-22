/**
 * Runs the whole protocol lifecycle against live BNB testnet state without broadcasting anything.
 *
 * Inputs are encrypted with real FHE and proven by Zama's testnet relayer; the transactions then run
 * through `eth_simulateV1` on Zama's deployed InputVerifier, FHEVMExecutor, ACL, HCULimit and cUSDCMock.
 * Decryption is out of reach here, since the KMS reads permissions from the real chain.
 */
import { readFile } from 'node:fs/promises';

import { memoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
  createPublicClient, createWalletClient, encodeDeployData, encodeFunctionData, getContractAddress, http, keccak256, numberToHex,
  parseAbi, parseEther, toHex, type Abi, type Address, type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { CAP_PRICE, FLOOR_PRICE, marketTerms, ORACLE_DESCRIPTION, simulatedHistory, USD, ZAMA_BSC_TESTNET } from './config.js';

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const { usdc, confidentialUsdc: token } = ZAMA_BSC_TESTNET;
const load = async (name: string) =>
  JSON.parse(await readFile(`artifacts/contracts/${name}.sol/${name}.json`, 'utf8')) as { abi: Abi; bytecode: Hex };
const [houseArtifact, oracleArtifact] = [await load('ObsuraClearinghouse'), await load('SimulatedBenchmarkOracle')];
const tokenAbi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount)',
  'function wrap(address to, uint256 amount)',
  'function confidentialTransferAndCall(address to, bytes32 amount, bytes inputProof, bytes data)',
]);

const deployer = privateKeyToAccount(generatePrivateKey());
const trader = privateKeyToAccount(generatePrivateKey());
const oracle = getContractAddress({ from: deployer.address, nonce: 0n });
const house = getContractAddress({ from: deployer.address, nonce: 1n });

const sdkFor = (account: typeof deployer) =>
  new ZamaSDK(
    createConfig({
      chains: [{ ...zamaBscTestnet, network: RPC }],
      publicClient,
      walletClient: createWalletClient({ account, chain: bscTestnet, transport: http(RPC) }),
      storage: memoryStorage,
      relayers: { [zamaBscTestnet.id]: node() },
    }),
  );
const started = Date.now();
const encrypt = (account: typeof deployer, contractAddress: Address, values: { value: bigint | boolean; type: string }[]) =>
  sdkFor(account).encrypt({ values: values as never, contractAddress, userAddress: account.address });

const pool = 1_000_000n * USD;
const quantity = 1_234n;
const collateral = 987_654_321n;
const [fund, deposit, order, withdrawal] = await Promise.all([
  encrypt(deployer, token, [{ value: pool, type: 'euint64' }]),
  encrypt(trader, token, [{ value: 2_000n * USD, type: 'euint64' }]),
  encrypt(trader, house, [
    { value: true, type: 'ebool' },
    { value: quantity, type: 'euint32' },
    { value: collateral, type: 'euint64' },
  ]),
  encrypt(trader, house, [{ value: 1_000n * USD, type: 'euint64' }]),
]);
console.log(`Relayer returned 4 verified input proofs in ${((Date.now() - started) / 1000).toFixed(1)}s`);

type Call = { label: string; from: Address; to?: Address; data: Hex; mustFail?: boolean };
const call = (label: string, from: Address, to: Address, abi: Abi | typeof tokenAbi, functionName: string, args: unknown[]): Call => ({
  label, from, to, data: encodeFunctionData({ abi: abi as Abi, functionName, args }),
});
const h = houseArtifact.abi;
const block = await publicClient.getBlock();
const terms = { ...marketTerms(oracle)[1] };
const openOrder = call('openPosition (3 encrypted inputs)', trader.address, house, h, 'openPosition', [
  1n, 2_400_000, order.encryptedValues[0], order.encryptedValues[1], order.encryptedValues[2], order.inputProof,
]);

const blocks: { time: bigint; calls: Call[] }[] = [
  {
    time: block.timestamp + 10n,
    calls: [
      { label: 'deploy oracle', from: deployer.address, data: encodeDeployData({ abi: oracleArtifact.abi, bytecode: oracleArtifact.bytecode, args: [deployer.address, ORACLE_DESCRIPTION, FLOOR_PRICE, CAP_PRICE, simulatedHistory(block.timestamp)] }) },
      { label: 'deploy clearinghouse', from: deployer.address, data: encodeDeployData({ abi: h, bytecode: houseArtifact.bytecode, args: [deployer.address, token] }) },
      call('openMarket', deployer.address, house, h, 'openMarket', [terms]),
      call('mint pool USDC', deployer.address, usdc, tokenAbi, 'mint', [deployer.address, pool]),
      call('approve', deployer.address, usdc, tokenAbi, 'approve', [token, pool]),
      call('shield pool', deployer.address, token, tokenAbi, 'wrap', [deployer.address, pool]),
    ],
  },
  {
    time: block.timestamp + 20n,
    calls: [
      call('fund clearing pool (encrypted)', deployer.address, token, tokenAbi, 'confidentialTransferAndCall', [
        house, fund.encryptedValues[0], fund.inputProof, keccak256(toHex('obsura.fundPool')),
      ]),
      call('mint trader USDC', trader.address, usdc, tokenAbi, 'mint', [trader.address, 2_000n * USD]),
      call('approve', trader.address, usdc, tokenAbi, 'approve', [token, 2_000n * USD]),
      call('shield', trader.address, token, tokenAbi, 'wrap', [trader.address, 2_000n * USD]),
      call('deposit (encrypted)', trader.address, token, tokenAbi, 'confidentialTransferAndCall', [
        house, deposit.encryptedValues[0], deposit.inputProof, '0x',
      ]),
    ],
  },
  { time: block.timestamp + 30n, calls: [{ ...openOrder, label: 'same order replayed by another wallet', from: deployer.address, mustFail: true }, openOrder] },
  {
    time: block.timestamp + 40n,
    calls: [
      call('reportPrice 2.65', deployer.address, oracle, oracleArtifact.abi, 'reportPrice', [2_650_000]),
      call('checkMargin', deployer.address, house, h, 'checkMargin', [1n]),
      call('withdraw (encrypted)', trader.address, house, h, 'withdraw', [withdrawal.encryptedValues[0], withdrawal.inputProof]),
    ],
  },
  {
    time: block.timestamp + 10n + terms.duration,
    calls: [
      call('reportPrice 2.70 after expiry', deployer.address, oracle, oracleArtifact.abi, 'reportPrice', [2_700_000]),
      call('fixSettlementPrice', trader.address, house, h, 'fixSettlementPrice', [1n, 62n]),
      call('settlePosition', trader.address, house, h, 'settlePosition', [1n]),
    ],
  },
];
// The order calldata is what an observer sees. It must not contain the plaintext size or collateral.
for (const secret of [quantity, collateral]) {
  if (openOrder.data.includes(toHex(secret, { size: 32 }).slice(2)) || openOrder.data.includes(toHex(secret, { size: 8 }).slice(2)))
    throw new Error('Plaintext found in order calldata');
}
console.log('Order calldata contains no plaintext size or collateral');

const result = (await publicClient.request({
  method: 'eth_simulateV1',
  params: [
    {
      blockStateCalls: blocks.map((b, i) => ({
        blockOverrides: { time: numberToHex(b.time) },
        ...(i === 0 && {
          stateOverrides: Object.fromEntries(
            [deployer, trader].map((a) => [a.address, { balance: numberToHex(parseEther('10')) }]),
          ),
        }),
        calls: b.calls.map(({ from, to, data }) => ({ from, to, input: data, gas: numberToHex(15_000_000) })),
      })),
    },
    numberToHex(block.number),
  ],
} as never)) as { calls: { status: Hex; gasUsed: Hex; error?: { message: string; data?: Hex } }[] }[];

let failed = false;
result.forEach((simulated, i) =>
  simulated.calls.forEach((r, j) => {
    const { label, mustFail } = blocks[i].calls[j];
    const ok = (r.status === '0x1') !== Boolean(mustFail);
    failed ||= !ok;
    console.log(`${ok ? (mustFail ? 'rejected' : 'ok      ') : 'FAIL    '} ${label.padEnd(38)} ${Number(r.gasUsed)} gas ${r.error ? JSON.stringify(r.error).slice(0, 300) : ''}`);
  }),
);
if (failed) process.exit(1);
console.log(`Simulated on live BNB testnet state at block ${block.number}. Nothing was broadcast.`);
process.exit(0);
