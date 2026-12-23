import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CAP, deploy, ENTRY, expectValuation, FLOOR, initialMargin, maintenanceMargin, perUnit, POOL, tradingFee, usd, USD,
} from '../test-support/helpers.js';

void describe('Financial correctness', { concurrency: false }, () => {
  void it('charges fee and collateral, and records encrypted exposure at open', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 500n, 300n * USD);
    const p = await env.reveal(id, env.alice);
    assert.equal(p.accepted, true);
    assert.equal(p.isLong, true);
    assert.equal(p.quantity, 500n);
    assert.equal(p.notional, 500n * ENTRY);
    assert.equal(p.collateral, 300n * USD);
    assert.equal(p.fee, tradingFee(500n, ENTRY));
    assert.equal(p.maintenanceMargin, maintenanceMargin(500n, ENTRY));
    assert.equal(await env.balanceOf(env.alice), 700n * USD - p.fee);
  });

  void it('values longs and shorts for up, down and flat prices', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const long = { isLong: true, quantity: 333n, collateral: 400n * USD };
    const short = { ...long, isLong: false };
    const longId = (await env.open(env.alice, true, long.quantity, long.collateral)).id;
    const shortId = (await env.open(env.alice, false, short.quantity, short.collateral)).id;

    for (const price of [ENTRY, usd(2.750001), usd(2.1)]) {
      await env.setPrice(price);
      for (const [id, leg] of [[longId, long], [shortId, short]] as const) {
        await env.house.write.checkMargin([id]);
        const seen = await env.reveal(id, env.alice);
        const want = expectValuation(leg, ENTRY, price);
        assert.equal(seen.pnl, want.pnl);
        assert.equal(seen.equity, want.equity);
        assert.equal(seen.maintenanceMargin, maintenanceMargin(leg.quantity, price));
        assert.equal(seen.liquidated, false);
      }
    }
  });

  void it('rounds per-unit margin up and enforces the initial margin to one micro-dollar', async () => {
    const env = await deploy();
    const price = usd(2.400003);
    assert.equal(perUnit(price, 2_000), 480_001n);
    await env.setPrice(price);
    await env.deposit(env.alice, 10_000n * USD);
    const required = initialMargin(1_001n, price);
    const short = await env.open(env.alice, true, 1_001n, required - 1n);
    const exact = await env.open(env.alice, true, 1_001n, required);
    assert.equal((await env.reveal(short.id, env.alice)).accepted, false);
    assert.equal((await env.reveal(exact.id, env.alice)).accepted, true);
  });

  void it('settles a long and an equal short to equal and opposite results', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    await env.deposit(env.bob, 1_000n * USD);
    const a = await env.open(env.alice, true, 1_000n, 600n * USD);
    const b = await env.open(env.bob, false, 1_000n, 600n * USD);
    await env.expireAt(usd(2.65));
    await env.house.write.settlePosition([a.id]);
    await env.house.write.settlePosition([b.id]);

    const fee = tradingFee(1_000n, ENTRY);
    const move = 1_000n * usd(0.25);
    assert.equal(await env.balanceOf(env.alice), 1_000n * USD - fee + move);
    assert.equal(await env.balanceOf(env.bob), 1_000n * USD - fee - move);
    const settled = await env.reveal(a.id, env.alice);
    assert.equal(settled.pnl, move);
    assert.equal(settled.payout, 600n * USD + move);
    assert.equal(settled.collateral, 0n);

    await env.house.write.withdrawPool();
    assert.equal(await env.tokenBalanceOf(env.owner), POOL + 2n * fee);
  });

  void it('returns collateral unchanged when the price does not move', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { id } = await env.open(env.alice, false, 100n, 60n * USD);
    await env.expireAt(ENTRY);
    await env.house.write.settlePosition([id]);
    assert.equal((await env.reveal(id, env.alice)).payout, 60n * USD);
    assert.equal(await env.balanceOf(env.alice), 100n * USD - tradingFee(100n, ENTRY));
  });

  void it('caps a loss at the position collateral and leaves the rest of the account untouched', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const collateral = initialMargin(1_000n, ENTRY);
    const { id } = await env.open(env.alice, true, 1_000n, collateral);
    await env.setPrice(usd(1.4));
    await env.expireAt(usd(1.2));
    await env.house.write.settlePosition([id]);
    const p = await env.reveal(id, env.alice);
    assert.equal(p.pnl, -1_000n * usd(1.2));
    assert.equal(p.payout, 0n);
    assert.equal(await env.balanceOf(env.alice), 1_000n * USD - collateral - tradingFee(1_000n, ENTRY));
  });

  void it('pays the maximum gain at both price bounds from the reserve', async () => {
    for (const [isLong, target] of [[true, CAP], [false, FLOOR]] as const) {
      const q = 1_000n;
      const maxGain = q * (isLong ? CAP - ENTRY : ENTRY - FLOOR);
      const env = await deploy({ pool: maxGain });
      await env.deposit(env.alice, 1_000n * USD);
      const { id } = await env.open(env.alice, isLong, q, 600n * USD);
      assert.equal((await env.reveal(id, env.alice)).accepted, true);
      await env.setPrice(isLong ? usd(4.5) : usd(1.2));
      await env.expireAt(target);
      await env.house.write.settlePosition([id]);
      assert.equal((await env.reveal(id, env.alice)).payout, 600n * USD + maxGain);
      await env.house.write.withdrawPool();
      assert.equal(await env.tokenBalanceOf(env.owner), tradingFee(q, ENTRY));
    }
  });

  void it('closes early at the current price, paying a long and a short exactly their equity', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const [long, short] = [await env.open(env.alice, true, 1_000n, 600n * USD), await env.open(env.alice, false, 500n, 300n * USD)];
    const price = usd(2.65);
    await env.setPrice(price);
    const start = await env.balanceOf(env.alice);
    for (const [{ id }, collateral, pnl] of [[long, 600n * USD, 250n * USD], [short, 300n * USD, -125n * USD]] as const) {
      await env.house.write.closePosition([id, Number(price)], { account: env.alice.account });
      const p = await env.reveal(id, env.alice);
      assert.deepEqual([p.pnl, p.payout, p.collateral, p.equity], [pnl, collateral + pnl, 0n, 0n]);
      assert.equal((await env.house.read.getPosition([id])).status, 6);
    }
    assert.equal(await env.balanceOf(env.alice), start + 850n * USD + 175n * USD);

    // Nothing is left behind in the contract: trader and pool together hold every micro-dollar.
    await env.withdraw(env.alice, start + 1_025n * USD);
    await env.house.write.withdrawPool();
    assert.equal((await env.tokenBalanceOf(env.alice)) + (await env.tokenBalanceOf(env.owner)), 1_000n * USD + POOL);
    assert.equal(await env.house.read.unsettledPositions(), 0n);
  });

  void it('prices markets with different units and limits independently', async () => {
    const env = await deploy();
    const now = BigInt(await env.networkHelpers.time.latest());
    const power = await env.viem.deployContract('SimulatedBenchmarkOracle', [
      env.owner.account.address, 'Simulated electricity', Number(usd(15)), Number(usd(120)), [{ price: Number(usd(45)), updatedAt: now }],
    ]);
    await env.house.write.openMarket([{ ...env.terms, resource: 'US electricity', unit: 'MWh', oracle: power.address, maxQuantity: 250 }]);
    await env.deposit(env.alice, 5_000n * USD);
    const order = await env.encryptOrder(env.alice, true, 100n, 1_000n * USD);
    await env.house.write.openPosition([2n, Number(usd(45)), order.handles[0], order.handles[1], order.handles[2], order.inputProof], {
      account: env.alice.account,
    });
    const id = await env.house.read.positionCount();
    assert.equal((await env.reveal(id, env.alice)).accepted, true);
    await env.setPrice(usd(2)); // the first market's price has no effect on this one
    await power.write.reportPrice([Number(usd(50))]);
    await env.house.write.closePosition([id, Number(usd(50))], { account: env.alice.account });
    assert.equal((await env.reveal(id, env.alice)).pnl, 500n * USD);
  });
});
