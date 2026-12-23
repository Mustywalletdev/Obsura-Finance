import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress } from 'viem';

import { dueTasks, gasFor } from '../keeper/tasks.js';
import { DAY, deploy, usd, USD, type Env } from '../test-support/helpers.js';

const HOUR = 3_600n;

/** The local chain has no Multicall3 contract, so the batch is read one call at a time. */
async function due(env: Env) {
  const { publicClient } = env;
  const multicall = async ({ contracts }: { contracts: never[] }) => Promise.all(contracts.map((c) => publicClient.readContract(c)));
  const tasks = await dueTasks(
    { getBlock: publicClient.getBlock, readContract: publicClient.readContract, multicall } as never,
    env.house.address,
  );
  return tasks.map(({ address, functionName, args }) => ({ address, functionName, args: [...args] }));
}
/** Sends the most urgent task from a wallet with no role. */
async function runFirst(env: Env) {
  const [task] = await due(env);
  const abi = task.functionName === 'advanceSimulation' ? env.oracle.abi : env.house.abi;
  await env.carol.writeContract({ abi, ...task } as never);
  return task.functionName;
}

void describe('Keeper', () => {
  void it('never offers a zero gas price, and replaces a stuck transaction', async () => {
    const node = (price: bigint, latest: number, pending: number) =>
      ({
        getGasPrice: () => Promise.resolve(price),
        getTransactionCount: ({ blockTag }: { blockTag?: string }) => Promise.resolve(blockTag === 'pending' ? pending : latest),
      }) as never;
    const address = getAddress(`0x${'11'.repeat(20)}`);
    assert.deepEqual(await gasFor(node(0n, 7, 7), address), { nonce: 7, gasPrice: 100_000_000n });
    assert.deepEqual(await gasFor(node(300_000_000n, 7, 7), address), { nonce: 7, gasPrice: 300_000_000n });
    assert.deepEqual(await gasFor(node(0n, 7, 9), address), { nonce: 7, gasPrice: 200_000_000n });
  });

  void it('leaves a fresh market alone and refreshes the price every four hours', async () => {
    const env = await deploy();
    assert.deepEqual(await due(env), []);
    await env.networkHelpers.time.increase(3n * HOUR);
    assert.deepEqual(await due(env), []);
    await env.networkHelpers.time.increase(HOUR);
    assert.equal(await runFirst(env), 'advanceSimulation');
    assert.deepEqual(await due(env), []);
  });

  void it('checks every open position once a day, then settles it a day after expiry', async () => {
    const env = await deploy({ terms: { duration: 3n * DAY } as never });
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    await env.networkHelpers.time.increase(DAY);
    assert.equal(await runFirst(env), 'advanceSimulation');
    assert.deepEqual(await due(env), [{ address: env.house.address, functionName: 'checkMargin', args: [id] }]);
    await runFirst(env);
    assert.deepEqual(await due(env), []);

    const { expiry } = await env.house.read.getMarket([1n]);
    await env.networkHelpers.time.increaseTo(expiry);
    assert.equal(await runFirst(env), 'advanceSimulation');
    assert.deepEqual(await due(env), [{ address: env.house.address, functionName: 'fixSettlementPrice', args: [1n, await env.oracle.read.latestRoundId()] }]);
    await runFirst(env);
    assert.deepEqual(await due(env), []);

    // The market has its settlement price, so no more updates are paid for.
    await env.networkHelpers.time.increaseTo(expiry + DAY);
    assert.deepEqual(await due(env), [{ address: env.house.address, functionName: 'settlePosition', args: [id] }]);
    await runFirst(env);
    assert.equal((await env.house.read.getPosition([id])).status, 5);
    assert.deepEqual(await due(env), []);
  });

  void it('keeps each live market priced, oldest first, and leaves finished markets and closed positions alone', async () => {
    const env = await deploy();
    const now = BigInt(await env.networkHelpers.time.latest());
    const history = [{ price: Number(usd(45)), updatedAt: now - HOUR }];
    const power = await env.viem.deployContract('SimulatedBenchmarkOracle', [
      env.owner.account.address, 'Simulated electricity', Number(usd(15)), Number(usd(120)), history,
    ]);
    await env.house.write.openMarket([{ ...env.terms, resource: 'US electricity', oracle: power.address, duration: 2n * DAY }]);
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    await env.house.write.closePosition([id, await env.currentPrice()], { account: env.alice.account });

    await env.networkHelpers.time.increase(DAY);
    const addresses = (await due(env)).map((task) => [getAddress(task.address), task.functionName]);
    assert.deepEqual(addresses, [
      [getAddress(power.address), 'advanceSimulation'],
      [getAddress(env.oracle.address), 'advanceSimulation'],
    ]);
    await runFirst(env);
    await runFirst(env);
    assert.deepEqual(await due(env), []);

    await env.networkHelpers.time.increase(DAY);
    for (const expected of ['advanceSimulation', 'advanceSimulation', 'fixSettlementPrice']) assert.equal(await runFirst(env), expected);
    await env.networkHelpers.time.increase(5n * HOUR);
    assert.deepEqual((await due(env)).map((task) => getAddress(task.address)), [getAddress(env.oracle.address)]);
  });
});
