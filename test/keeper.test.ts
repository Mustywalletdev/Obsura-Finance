import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dueTasks } from '../keeper/tasks.js';
import { DAY, deploy, USD, type Env } from '../test-support/helpers.js';

const HOUR = 3_600n;

/** The local chain has no Multicall3 contract, so the batch is read one call at a time. */
async function due(env: Env) {
  const { publicClient } = env;
  const multicall = async ({ contracts }: { contracts: never[] }) => Promise.all(contracts.map((c) => publicClient.readContract(c)));
  const tasks = await dueTasks(
    { getBlock: publicClient.getBlock, readContract: publicClient.readContract, multicall } as never,
    { clearinghouse: env.house.address, oracle: env.oracle.address },
  );
  return tasks.map(({ functionName, args }) => ({ functionName, args: [...args] }));
}
/** Sends the most urgent task from a wallet with no role. */
async function runFirst(env: Env) {
  const [task] = await due(env);
  const contract = task.functionName === 'advanceSimulation' ? env.oracle : env.house;
  await env.carol.writeContract({ address: contract.address, abi: contract.abi, ...task } as never);
  return task.functionName;
}

void describe('Keeper', () => {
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
    assert.deepEqual(await due(env), [{ functionName: 'checkMargin', args: [id] }]);
    await runFirst(env);
    assert.deepEqual(await due(env), []);

    const { expiry } = await env.house.read.getMarket([1n]);
    await env.networkHelpers.time.increaseTo(expiry);
    assert.equal(await runFirst(env), 'advanceSimulation');
    assert.deepEqual(await due(env), [{ functionName: 'fixSettlementPrice', args: [1n, await env.oracle.read.latestRoundId()] }]);
    await runFirst(env);
    assert.deepEqual(await due(env), []);

    await env.networkHelpers.time.increaseTo(expiry + DAY);
    assert.equal(await runFirst(env), 'advanceSimulation');
    assert.deepEqual(await due(env), [{ functionName: 'settlePosition', args: [id] }]);
    await runFirst(env);
    assert.equal((await env.house.read.getPosition([id])).status, 5);
    assert.deepEqual(await due(env), []);
  });
});
