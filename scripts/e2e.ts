/**
 * Live end-to-end check of a deployment with three wallets, using the Zama SDK for encryption and
 * KMS decryption. Broadcasts real transactions. Needs DEPLOYER_PRIVATE_KEY and TRADER_PRIVATE_KEY.
 */
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

import { cleartext, memoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet, hardhat as zamaHardhat } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { network } from 'hardhat';
import { createPublicClient, createWalletClient, formatUnits, http, parseEther, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { bscTestnet, hardhat } from 'viem/chains';

import { H100, LOCAL_CLEARTEXT_GATEWAY, marketTerms, USD } from './config.js';

const { viem, networkConfig } = await network.create();
const isLocal = networkConfig.chainId === 31337;
const RPC = isLocal ? 'http://127.0.0.1:8545' : (process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com');
const chain = isLocal ? hardhat : bscTestnet;
const zamaChain = { ...(isLocal ? { ...zamaHardhat, ...LOCAL_CLEARTEXT_GATEWAY } : zamaBscTestnet), network: RPC };
const publicClient = createPublicClient({ chain, transport: http(RPC) });

const d = isLocal
  ? JSON.parse((await readFile('web/.env.development.local', 'utf8')).match(/VITE_LOCAL_DEPLOYMENT=(.*)/)![1])
  : JSON.parse(await readFile('web/src/deployments.json', 'utf8'))['97'];
if (!d) throw new Error('No deployment recorded for this chain. Run the deploy script first.');

const LOCAL_KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
] as const;
const key = (name: string, i: number) => {
  const value = isLocal ? LOCAL_KEYS[i] : process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value as Hex;
};
const owner = privateKeyToAccount(key('DEPLOYER_PRIVATE_KEY', 0));
const trader = privateKeyToAccount(key('TRADER_PRIVATE_KEY', 1));
const outsider = privateKeyToAccount(generatePrivateKey());

const connect = (account: PrivateKeyAccount) => {
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  const sdk = new ZamaSDK(
    createConfig({
      chains: [zamaChain], publicClient, walletClient, storage: memoryStorage,
      relayers: { [zamaChain.id]: isLocal ? cleartext() : node() },
    } as never),
  );
  return { account, walletClient, sdk };
};
const [O, T, X] = [owner, trader, outsider].map(connect);
const house = await viem.getContractAt('ObsuraClearinghouse', d.clearinghouse as Address);
const oracle = await viem.getContractAt('SimulatedBenchmarkOracle', d.oracles[H100.resource] as Address);
const token = await viem.getContractAt('LocalConfidentialUSDC', d.collateralToken as Address);
const usdc = await viem.getContractAt('LocalUSDC', d.underlyingToken as Address);

type Party = typeof O;
async function send(label: string, party: Party, target: { address: Address; abi: readonly unknown[] }, functionName: string, args: unknown[]) {
  const request = { address: target.address, abi: target.abi, functionName, args, account: party.account } as never;
  await publicClient.simulateContract(request);
  const hash = await party.walletClient.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, 'success', label);
  console.log(`  ${label.padEnd(34)} ${hash}`);
  return hash;
}
const encrypt = (party: Party, contractAddress: Address, values: { value: bigint | boolean; type: string }[]) =>
  party.sdk.encrypt({ values: values as never, contractAddress, userAddress: party.account.address });
async function decrypt(party: Party, handles: Hex[], contractAddress: Address = house.address) {
  const out = await party.sdk.decryption.decryptValues(handles.map((encryptedValue) => ({ encryptedValue, contractAddress })) as never);
  return handles.map((h) => (out as Record<Hex, bigint | boolean>)[h]);
}
const free = async () => (await decrypt(T, [(await house.read.confidentialBalanceOf([trader.address])) as Hex]))[0] as bigint;
const usd = (v: bigint) => `$${formatUnits(v, 6)}`;

console.log(`Chain ${chain.id}, clearinghouse ${house.address}`);
if ((await publicClient.getBalance({ address: trader.address })) < parseEther('0.002')) {
  const hash = await O.walletClient.sendTransaction({ account: owner, chain, to: trader.address, value: parseEther('0.003') });
  await publicClient.waitForTransactionReceipt({ hash });
}

console.log('1. Shield and deposit');
const amount = 2_000n * USD;
await send('mint mock USDC', T, usdc, 'mint', [trader.address, amount]);
await send('approve', T, usdc, 'approve', [token.address, amount]);
await send('shield', T, token, 'wrap', [trader.address, amount]);
const dep = await encrypt(T, token.address, [{ value: amount, type: 'euint64' }]);
await send('deposit (encrypted)', T, token, 'confidentialTransferAndCall', [house.address, dep.encryptedValues[0], dep.inputProof, '0x']);
const start = await free();
console.log(`  trader decrypts free balance       ${usd(start)}`);

console.log('2. Open a confidential long');
const minutes = Number(process.env.E2E_MARKET_SECONDS ?? 240);
await send('open short-dated market', O, house, 'openMarket', [marketTerms(H100, oracle.address, BigInt(minutes))]);
const marketId = await house.read.marketCount();
const latest = async () => (await oracle.read.getRound([await oracle.read.latestRoundId()])) as { price: number; updatedAt: bigint };
if ((await publicClient.getBlock()).timestamp - (await latest()).updatedAt > 3_600n) await send('refresh benchmark', O, oracle, 'advanceSimulation', []);
const entry = (await latest()).price;
const quantity = 1_000n;
const collateral = 700n * USD;
const order = await encrypt(T, house.address, [
  { value: true, type: 'ebool' }, { value: quantity, type: 'euint32' }, { value: collateral, type: 'euint64' },
]);
const openHash = await send('openPosition', T, house, 'openPosition', [marketId, entry, ...order.encryptedValues, order.inputProof]);
const { input } = await publicClient.getTransaction({ hash: openHash });
if (!isLocal) assert.ok(!input.includes(collateral.toString(16).padStart(16, '0')), 'collateral leaked in calldata');
const id = (await house.read.positionsOf([trader.address])).at(-1)!;

console.log('3. Move the benchmark and run encrypted margin checks');
const mark = Math.min(Math.round(entry * 1.05), 5_000_000);
await send(`reportPrice ${mark / 1e6}`, O, oracle, 'reportPrice', [mark]);
await send('checkMargin', O, house, 'checkMargin', [id]);

console.log('4. Authorised and unauthorised decryption');
const p = await house.read.getPosition([id]);
const [accepted, q, pnl, profit, equity, liquidated] = await decrypt(T, [p.accepted, p.quantity, p.pnl, p.pnlIsProfit, p.equity, p.liquidated] as Hex[]);
assert.equal(accepted, true);
assert.equal(BigInt(q), quantity);
assert.equal(pnl, quantity * BigInt(mark - entry));
assert.equal(profit, true);
assert.equal(equity, collateral + (pnl as bigint));
assert.equal(liquidated, false);
console.log(`  trader reads PnL ${usd(pnl as bigint)}, equity ${usd(equity as bigint)}`);
for (const [name, party] of [['protocol owner', O], ['unrelated wallet', X]] as const) {
  await assert.rejects(decrypt(party, [p.quantity as Hex]), (e: Error) => {
    console.log(`  ${name} refused: ${e.message.split('\n')[0].slice(0, 120)}`);
    return true;
  });
}

console.log('5. Expire and settle');
const { expiry } = await house.read.getMarket([marketId]);
if (isLocal) {
  await publicClient.request({ method: 'evm_increaseTime' as never, params: [minutes] as never });
  await publicClient.request({ method: 'evm_mine' as never, params: [] as never });
}
while ((await publicClient.getBlock()).timestamp <= expiry) await new Promise((r) => setTimeout(r, 5_000));
const final = Math.min(Math.round(mark * 1.02), 5_000_000);
await send(`reportPrice ${final / 1e6}`, O, oracle, 'reportPrice', [final]);
await send('fixSettlementPrice', T, house, 'fixSettlementPrice', [marketId, await oracle.read.latestRoundId()]);
await send('settlePosition', T, house, 'settlePosition', [id]);
const settled = await house.read.getPosition([id]);
const settlement = (await house.read.getMarket([marketId])).settlementPrice;
const [payout, fee] = (await decrypt(T, [settled.payout, settled.fee] as Hex[])) as bigint[];
const end = await free();
assert.equal(payout, collateral + quantity * BigInt(settlement - entry));
assert.equal(end, start - collateral - fee + payout);
console.log(`  payout ${usd(payout)}, fee ${usd(fee)}, balance ${usd(start)} -> ${usd(end)}`);
await assert.rejects(send('second settlement', T, house, 'settlePosition', [id]), /PositionNotActive/);
console.log('  second settlement rejected');

console.log('6. Close another position early');
const early = await encrypt(T, house.address, [
  { value: false, type: 'ebool' }, { value: 100n, type: 'euint32' }, { value: 100n * USD, type: 'euint64' },
]);
const opened = (await latest()).price;
await send('openPosition', T, house, 'openPosition', [1n, opened, ...early.encryptedValues, early.inputProof]);
const second = (await house.read.positionsOf([trader.address])).at(-1)!;
const moved = Math.round(opened * 0.98);
await send(`reportPrice ${moved / 1e6}`, O, oracle, 'reportPrice', [moved]);
await assert.rejects(send('close by operator', O, house, 'closePosition', [second, moved]), /NotPositionOwner/);
console.log('  operator closing it rejected');
await send('closePosition', T, house, 'closePosition', [second, moved]);
const closed = await house.read.getPosition([second]);
const [closedPayout, closedFee] = (await decrypt(T, [closed.payout, closed.fee] as Hex[])) as bigint[];
assert.equal(closedPayout, 100n * USD + 100n * BigInt(opened - moved));
await assert.rejects(decrypt(O, [closed.payout as Hex]));
const afterClose = await free();
assert.equal(afterClose, end - closedFee + closedPayout - 100n * USD);
console.log(`  payout ${usd(closedPayout)}, balance ${usd(afterClose)}. The operator cannot read it`);

console.log('7. Withdraw');
const w = await encrypt(T, house.address, [{ value: afterClose, type: 'euint64' }]);
await send('withdraw (encrypted)', T, house, 'withdraw', [w.encryptedValues[0], w.inputProof]);
assert.equal(await free(), 0n);
console.log('All checks passed.');
process.exit(0);
