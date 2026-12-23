/**
 * Cloudflare Worker that keeps the testnet deployment usable: a fresh price, settlement prices, margin checks and
 * settlements. It runs on a timer, has no public address, and signs with its own wallet, which holds only gas money.
 */
import { createPublicClient, createWalletClient, fallback, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import deployments from '../web/src/deployments.json' with { type: 'json' };
import { dueTasks, gasFor } from './tasks.js';

const { clearinghouse } = deployments['97'];
const transport = fallback([http('https://bsc-testnet-rpc.publicnode.com'), http('https://bsc-testnet.bnbchain.org')]);

export default {
  async scheduled(_event: unknown, env: { KEEPER_PRIVATE_KEY: Hex }) {
    const client = createPublicClient({ chain: bscTestnet, transport });
    const wallet = createWalletClient({ account: privateKeyToAccount(env.KEEPER_PRIVATE_KEY), chain: bscTestnet, transport });
    const [tasks, gas] = await Promise.all([dueTasks(client, clearinghouse as Address), gasFor(client, wallet.account.address)]);
    // One transaction a run stays inside the free plan's limits. A task that would fail gives way to the next one.
    for (const task of tasks.slice(0, 5)) {
      const label = `${task.address} ${task.functionName}(${task.args.join(', ')})`;
      try {
        console.log(label, await wallet.writeContract({ ...task, ...gas } as Parameters<typeof wallet.writeContract>[0]));
        return;
      } catch (error) {
        console.error(label, error instanceof Error ? error.message : error);
      }
    }
  },
};
