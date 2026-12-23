import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { toHex, zeroHash, type Hex } from 'viem';

import { deploy, ENTRY, houseLogs, rejectsWith, usd, USD } from '../test-support/helpers.js';

const FIELDS = [
  'accepted', 'isLong', 'quantity', 'notional', 'collateral', 'fee', 'pnlIsProfit', 'pnl', 'equity',
  'maintenanceMargin', 'liquidated', 'payout',
] as const;
const DENIED = /not authorized|not allowed|NotAuthorized/i;

void describe('Confidentiality', () => {
  void it('lets only the trader decrypt a position, at every stage of its life', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 321n, 300n * USD);
    const decryptAs = async (handle: Hex, wallet: typeof env.alice, type: string) => {
      const base = { contractAddress: env.house.address, userAddress: wallet.account.address, options: await env.permit() };
      if (type === 'quantity') return env.fhevm.helpers.decryptUint32({ euint32: handle, ...base });
      if (['accepted', 'isLong', 'pnlIsProfit', 'liquidated'].includes(type))
        return env.fhevm.helpers.decryptBool({ ebool: handle, ...base });
      return env.fhevm.helpers.decryptUint64({ euint64: handle, ...base });
    };
    const check = async () => {
      const p = await env.house.read.getPosition([id]);
      for (const field of FIELDS) {
        await decryptAs(p[field] as Hex, env.alice, field);
        // Neither another trader nor the protocol owner has access.
        await rejectsWith(decryptAs(p[field] as Hex, env.bob, field), DENIED);
        await rejectsWith(decryptAs(p[field] as Hex, env.owner, field), DENIED);
      }
      const balance = (await env.house.read.confidentialBalanceOf([env.alice.account.address])) as Hex;
      await rejectsWith(env.read64(balance, env.bob), DENIED);
      await rejectsWith(env.read64(balance, env.owner), DENIED);
    };
    await check();
    await env.setPrice(usd(2.5));
    await env.house.write.checkMargin([id], { account: env.bob.account });
    await check();
    await env.expireAt(usd(2.6));
    await env.house.write.settlePosition([id], { account: env.bob.account });
    await check();
  });

  void it('rejects an encrypted order replayed by another wallet', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { handles, inputProof } = await env.encryptOrder(env.alice, true, 10n, 100n * USD);
    await assert.rejects(
      env.house.write.openPosition([1n, Number(ENTRY), handles[0], handles[1], handles[2], inputProof], {
        account: env.bob.account,
      }),
    );
    assert.equal(await env.house.read.positionCount(), 0n);
  });

  void it('rejects handles without a valid proof', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { handles } = await env.encryptOrder(env.alice, true, 10n, 100n * USD);
    await assert.rejects(
      env.house.write.openPosition([1n, Number(ENTRY), handles[0], handles[1], handles[2], '0x'], {
        account: env.alice.account,
      }),
    );
  });

  void it("rejects another trader's balance handle as a withdrawal amount", async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const stolen = (await env.house.read.confidentialBalanceOf([env.alice.account.address])) as Hex;
    await assert.rejects(env.house.write.withdraw([stolen, '0x'], { account: env.bob.account }));
  });

  void it('emits the same events, carrying no plaintext, whether an order is accepted or not', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const quantity = 73_421n;
    const collateral = 345_678_901n;
    const good = await env.open(env.alice, true, 411n, collateral);
    const rejected = await env.open(env.alice, true, quantity, collateral);
    assert.equal((await env.reveal(good.id, env.alice)).accepted, true);
    assert.equal((await env.reveal(rejected.id, env.alice)).accepted, false);

    const a = await houseLogs(env, good.hash);
    const b = await houseLogs(env, rejected.hash);
    assert.deepEqual(a.parsed.map((l) => l.eventName), b.parsed.map((l) => l.eventName));
    assert.equal(a.receipt.status, b.receipt.status);
    const secrets = [411n, quantity, collateral, 411n * ENTRY, quantity * ENTRY].map((v) => toHex(v, { size: 32 }).slice(2));
    for (const log of [...a.raw, ...b.raw]) {
      for (const secret of secrets) assert.ok(!`${log.topics.join('')}${log.data}`.includes(secret));
    }
  });

  void it('makes a liquidating and a non-liquidating margin check look the same', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 2_000n * USD);
    const weak = await env.open(env.alice, true, 1_000n, 480n * USD);
    const strong = await env.open(env.alice, true, 1_000n, 1_400n * USD);
    await env.setPrice(usd(2.0));
    const results: Awaited<ReturnType<typeof houseLogs>>[] = [];
    for (const { id } of [weak, strong]) {
      const hash = await env.house.write.checkMargin([id], { account: env.bob.account });
      results.push(await houseLogs(env, hash));
      assert.equal((await env.house.read.getPosition([id])).status, 3);
    }
    assert.equal((await env.reveal(weak.id, env.alice)).liquidated, true);
    assert.equal((await env.reveal(strong.id, env.alice)).liquidated, false);
    const shape = (r: (typeof results)[number]) => r.parsed.map((l) => [l.eventName, Object.keys(l.args)]);
    assert.deepEqual(shape(results[0]), shape(results[1]));
  });

  void it('makes closing a winning, a liquidated and a rejected position look the same', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 3_000n * USD);
    const strong = await env.open(env.alice, true, 411n, 1_400n * USD);
    const weak = await env.open(env.alice, true, 1_000n, 480n * USD);
    const rejected = await env.open(env.alice, true, 1_000n, 1n);
    await env.setPrice(usd(2.0));
    await env.house.write.checkMargin([weak.id]);
    await env.setPrice(usd(2.5));
    const results: Awaited<ReturnType<typeof houseLogs>>[] = [];
    for (const { id } of [strong, weak, rejected]) {
      const hash = await env.house.write.closePosition([id, Number(usd(2.5))], { account: env.alice.account });
      results.push(await houseLogs(env, hash));
      const p = await env.house.read.getPosition([id]);
      assert.equal(p.status, 6);
      await assert.rejects(env.read64(p.payout as Hex, env.bob));
      await assert.rejects(env.read64(p.payout as Hex, env.owner));
    }
    const payouts = await Promise.all([strong, weak, rejected].map(async ({ id }) => (await env.reveal(id, env.alice)).payout));
    assert.equal(payouts[0], 1_400n * USD + 411n * usd(0.1));
    assert.equal(payouts[2], 0n);
    const shape = (r: (typeof results)[number]) => r.parsed.map((l) => [l.eventName, Object.keys(l.args)]);
    assert.deepEqual(shape(results[0]), shape(results[1]));
    assert.deepEqual(shape(results[0]), shape(results[2]));
    for (const { raw } of results) {
      for (const secret of [411n, payouts[0]]) {
        const hex = toHex(secret, { size: 32 }).slice(2);
        for (const log of raw) assert.ok(!`${log.topics.join('')}${log.data}`.includes(hex));
      }
    }
  });

  void it('stores no plaintext trader value in the public position view', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, false, 77n, 123_456_789n);
    const p = await env.house.read.getPosition([id]);
    for (const field of FIELDS) {
      assert.match(p[field] as Hex, /^0x[0-9a-f]{64}$/);
      assert.notEqual(p[field], zeroHash);
    }
    const publicFields = Object.keys(p).filter((k) => !(FIELDS as readonly string[]).includes(k)).sort();
    assert.deepEqual(publicFields, ['entryPrice', 'lastRiskAt', 'lastRiskPrice', 'marketId', 'openedAt', 'status', 'trader']);
  });
});
