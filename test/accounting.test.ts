import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  deploy, ENTRY, expectValuation, initialMargin, liquidationFee, maintenanceMargin, POOL, tradingFee, usd, USD,
} from '../test-support/helpers.js';

/** Small deterministic generator, so a failure reproduces. */
function rng(seed: number) {
  let state = seed;
  return (limit: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state % limit;
  };
}

void describe('Accounting against a plaintext reference model', () => {
  for (const seed of [7, 2026]) {
    void it(`matches the model through opens, price moves, margin checks and settlement (seed ${seed})`, async () => {
      const env = await deploy();
      const random = rng(seed);
      const traders = [env.alice, env.bob, env.carol];
      const balances = [0n, 0n, 0n];
      let pool = POOL;
      const book: { id: bigint; who: number; isLong: boolean; quantity: bigint; collateral: bigint; entry: bigint; dead: boolean }[] = [];

      for (const [i, wallet] of traders.entries()) {
        const amount = BigInt(2_000 + random(3_000)) * USD;
        await env.deposit(wallet, amount);
        balances[i] = amount;
      }

      let price = ENTRY;
      for (let round = 0; round < 3; round++) {
        for (const [who, wallet] of traders.entries()) {
          const isLong = random(2) === 1;
          const quantity = BigInt(1 + random(2_500));
          const collateral = (initialMargin(quantity, price) * BigInt(85 + random(60))) / 100n;
          const { id } = await env.open(wallet, isLong, quantity, collateral);
          const fee = tradingFee(quantity, price);
          const ok = collateral >= initialMargin(quantity, price) && collateral + fee <= balances[who];
          assert.equal((await env.reveal(id, wallet)).accepted, ok);
          if (ok) {
            balances[who] -= collateral + fee;
            pool += fee;
          }
          book.push({ id, who, isLong, quantity: ok ? quantity : 0n, collateral: ok ? collateral : 0n, entry: price, dead: !ok });
        }
        price = (price * BigInt(8_200 + random(3_800))) / 10_000n;
        await env.setPrice(price);
        for (const p of book) {
          await env.house.write.checkMargin([p.id]);
          if (p.dead) continue;
          const { equity } = expectValuation(p, p.entry, price);
          if (equity < maintenanceMargin(p.quantity, price)) {
            const refund = equity - liquidationFee(p.quantity, price, equity);
            balances[p.who] += refund;
            pool += p.collateral - refund;
            Object.assign(p, { quantity: 0n, collateral: 0n, dead: true });
            assert.equal((await env.reveal(p.id, traders[p.who])).liquidated, true);
          }
        }
        for (const [i, wallet] of traders.entries()) assert.equal(await env.balanceOf(wallet), balances[i]);
      }

      price = (price * 11n) / 10n;
      await env.expireAt(price);
      for (const p of book) {
        await env.house.write.settlePosition([p.id]);
        const { equity } = expectValuation(p, p.entry, price);
        balances[p.who] += equity;
        pool += p.collateral - equity;
      }
      for (const [i, wallet] of traders.entries()) {
        assert.equal(await env.balanceOf(wallet), balances[i]);
        await env.withdraw(wallet, balances[i]);
        assert.equal(await env.tokenBalanceOf(wallet), balances[i]);
        assert.equal(await env.balanceOf(wallet), 0n);
      }
      await env.house.write.withdrawPool();
      // Every micro-dollar is accounted for: the pool is exactly what the traders did not take.
      assert.equal(await env.tokenBalanceOf(env.owner), pool);
    });
  }

  void it('liquidates once, keeps the realised result and ignores repeats', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 1_000n, 500n * USD);
    const price = usd(2.1);
    await env.setPrice(price);
    await env.house.write.checkMargin([id], { account: env.bob.account });

    const equity = 500n * USD - 1_000n * usd(0.3);
    const refund = equity - liquidationFee(1_000n, price, equity);
    const expected = 500n * USD - tradingFee(1_000n, ENTRY) + refund;
    const first = await env.reveal(id, env.alice);
    assert.deepEqual(
      [first.liquidated, first.quantity, first.collateral, first.payout, first.pnl],
      [true, 0n, 0n, refund, -300n * USD],
    );
    assert.equal(await env.balanceOf(env.alice), expected);

    await env.house.write.checkMargin([id]);
    assert.deepEqual(await env.reveal(id, env.alice), first);
    assert.equal(await env.balanceOf(env.alice), expected);

    await env.expireAt(usd(2.5));
    await env.house.write.settlePosition([id]);
    assert.deepEqual(await env.reveal(id, env.alice), first);
    assert.equal(await env.balanceOf(env.alice), expected);
  });

  void it('does not liquidate at exactly maintenance margin', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const price = usd(2.1);
    // equity = collateral - 1000 * 0.30 = 1000 * 0.21
    const { id } = await env.open(env.alice, true, 1_000n, 510n * USD);
    await env.setPrice(price);
    await env.house.write.checkMargin([id]);
    assert.equal((await env.reveal(id, env.alice)).liquidated, false);
    await env.setPrice(price - 1n);
    await env.house.write.checkMargin([id]);
    assert.equal((await env.reveal(id, env.alice)).liquidated, true);
  });
});
