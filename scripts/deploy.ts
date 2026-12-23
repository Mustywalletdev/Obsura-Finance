import { readFile, writeFile } from 'node:fs/promises';

import { network } from 'hardhat';
import { formatEther, type Address, type Hex } from 'viem';

import { DAY, H100, HOUR, marketTerms, oracleArgs, POOL_FUNDING, RESOURCES, USD, ZAMA_BSC_TESTNET } from './config.js';

const { viem } = await network.create();
const publicClient = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const chainId = await publicClient.getChainId();
const isLocal = chainId === 31337;
if (!isLocal && chainId !== 97) throw new Error(`Refusing to deploy to chain ${chainId}. Use localhost or bscTestnet.`);

const me = deployer.account.address;
const before = await publicClient.getBalance({ address: me });
console.log(`Deploying to chain ${chainId} from ${me} (${formatEther(before)} native)`);
if (before === 0n) throw new Error(`${me} has no gas funds.`);

const confirm = async (label: string, hash: Hex) => {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
  console.log(`  ${label}: ${hash}`);
  return receipt;
};

let usdcAddress: Address = ZAMA_BSC_TESTNET.usdc;
let tokenAddress: Address = ZAMA_BSC_TESTNET.confidentialUsdc;
if (isLocal) {
  usdcAddress = (await viem.deployContract('LocalUSDC')).address;
  tokenAddress = (await viem.deployContract('LocalConfidentialUSDC', [usdcAddress])).address;
}
const usdc = await viem.getContractAt('LocalUSDC', usdcAddress);
const token = await viem.getContractAt('LocalConfidentialUSDC', tokenAddress);

const startBlock = await publicClient.getBlock();
const oracles = {} as Record<(typeof RESOURCES)[number]['resource'], Address>;
for (const r of RESOURCES) {
  oracles[r.resource] = (await viem.deployContract('SimulatedBenchmarkOracle', [...oracleArgs(r, me, startBlock.timestamp)])).address;
  console.log(`  SimulatedBenchmarkOracle, ${r.resource}: ${oracles[r.resource]}`);
}
const house = await viem.deployContract('ObsuraClearinghouse', [me, tokenAddress]);
console.log(`  ObsuraClearinghouse: ${house.address}`);
// The second series lasts an hour, so the full lifecycle can be completed in one sitting.
const [first, ...others] = RESOURCES.map((r) => marketTerms(r, oracles[r.resource], 90n * DAY));
for (const terms of [first, marketTerms(H100, oracles[H100.resource], HOUR), ...others]) {
  await confirm(`open ${terms.resource}, ${terms.duration / HOUR} hours`, await house.write.openMarket([terms]));
}

// The mock USDC allows one million per mint.
for (let left = POOL_FUNDING; left > 0n; left -= 1_000_000n * USD) {
  await confirm('mint mock USDC', await usdc.write.mint([me, left > 1_000_000n * USD ? 1_000_000n * USD : left]));
}
await confirm('approve', await usdc.write.approve([tokenAddress, POOL_FUNDING]));
await confirm('shield', await token.write.wrap([me, POOL_FUNDING]));
// The deployer may spend its own balance handle, so funding needs no relayer round trip.
const handle = (await token.read.confidentialBalanceOf([me])) as Hex;
const fund = token.write.confidentialTransferAndCall as unknown as (args: [Address, Hex, Hex]) => Promise<Hex>;
await confirm('fund clearing pool', await fund([house.address, handle, await house.read.fundPoolData()]));

const deployment = {
  clearinghouse: house.address,
  oracles,
  collateralToken: tokenAddress,
  underlyingToken: usdcAddress,
  deployer: me,
  startBlock: Number(startBlock.number),
};
if (isLocal) {
  await writeFile('web/.env.development.local', `VITE_CHAIN=local\nVITE_LOCAL_DEPLOYMENT=${JSON.stringify(deployment)}\n`);
  console.log('Wrote web/.env.development.local');
} else {
  const path = 'web/src/deployments.json';
  const all = JSON.parse(await readFile(path, 'utf8'));
  all[chainId] = deployment;
  await writeFile(path, `${JSON.stringify(all, null, 2)}\n`);
  console.log(`Wrote ${path}`);
}
const after = await publicClient.getBalance({ address: me });
console.log(`Gas spent: ${formatEther(before - after)}`);
