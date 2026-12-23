import { network } from 'hardhat';
import type { Address } from 'viem';

import deployments from '../web/src/deployments.json' with { type: 'json' };
import { DAY, marketTerms, RESOURCES } from './config.js';

// Opens another series on the deployed contracts, on the usual terms. Set MARKET_DAYS to choose how long it
// runs, and MARKET_RESOURCE to choose what it tracks, such as "NVIDIA B200". The default is the H100.
const days = Number(process.env.MARKET_DAYS);
if (!Number.isInteger(days) || days < 1 || days > 366) throw new Error('Set MARKET_DAYS to a whole number from 1 to 366.');
const resource = RESOURCES.find((r) => r.resource === (process.env.MARKET_RESOURCE ?? 'NVIDIA H100'));
if (!resource) throw new Error(`Set MARKET_RESOURCE to one of: ${RESOURCES.map((r) => r.resource).join(', ')}.`);
const { viem } = await network.create();
const client = await viem.getPublicClient();
if ((await client.getChainId()) !== 97) throw new Error('Use --network bscTestnet.');

const { clearinghouse, oracles } = deployments['97'];
const house = await viem.getContractAt('ObsuraClearinghouse', clearinghouse as Address);
const hash = await house.write.openMarket([marketTerms(resource, oracles[resource.resource] as Address, BigInt(days) * DAY)]);
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') throw new Error(`openMarket reverted: ${hash}`);
const id = await house.read.marketCount();
const { expiry } = await house.read.getMarket([id]);
console.log(`Series ${id} is open until ${new Date(Number(expiry) * 1000).toISOString()}: ${hash}`);
