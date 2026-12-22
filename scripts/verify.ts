import { verifyContract } from '@nomicfoundation/hardhat-verify/verify';
import hre, { network } from 'hardhat';
import type { Address } from 'viem';

import deployments from '../web/src/deployments.json' with { type: 'json' };
import { CAP_PRICE, FLOOR_PRICE, ORACLE_DESCRIPTION, simulatedHistory } from './config.js';

// Publishes the source of the deployed contracts, so anyone can check it matches the code on chain.
// Sourcify needs no key. BscScan is included when ETHERSCAN_API_KEY is set.
const { viem } = await network.create();
const client = await viem.getPublicClient();
if ((await client.getChainId()) !== 97) throw new Error('Use --network bscTestnet.');
const { clearinghouse, oracle, collateralToken, deployer, startBlock } = deployments['97'];
const { timestamp } = await client.getBlock({ blockNumber: BigInt(startBlock) });

const contracts = [
  {
    address: clearinghouse as Address,
    contract: 'contracts/ObsuraClearinghouse.sol:ObsuraClearinghouse',
    constructorArgs: [deployer, collateralToken],
  },
  {
    address: oracle as Address,
    contract: 'contracts/SimulatedBenchmarkOracle.sol:SimulatedBenchmarkOracle',
    constructorArgs: [deployer, ORACLE_DESCRIPTION, FLOOR_PRICE, CAP_PRICE, simulatedHistory(timestamp)],
  },
];
for (const target of contracts) {
  await verifyContract({ ...target, provider: 'sourcify' }, hre);
  if (process.env.ETHERSCAN_API_KEY) await verifyContract({ ...target, provider: 'etherscan' }, hre);
}
