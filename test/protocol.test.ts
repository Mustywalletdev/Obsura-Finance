import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress, zeroAddress, type Hex } from 'viem';

import { DAY, deploy, ENTRY, houseLogs, initialMargin, rejectsWith, TERMS, tradingFee, usd, USD } from '../test-support/helpers.js';

void describe('Collateral and withdrawals', () => {
  void it('withdraws free balance but never collateral backing a position', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    await env.open(env.alice, true, 1_000n, 600n * USD);
    const free = 400n * USD - tradingFee(1_000n, ENTRY);
    await env.withdraw(env.alice, free + 1n);
    assert.equal(await env.balanceOf(env.alice), free);
    assert.equal(await env.tokenBalanceOf(env.alice), 0n);
    await env.withdraw(env.alice, free);
    assert.equal(await env.balanceOf(env.alice), 0n);
    assert.equal(await env.tokenBalanceOf(env.alice), free);
  });

  void it('removes collateral only down to the initial margin at the current price', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 1_000n, 900n * USD);
    const price = usd(2.2);
    await env.setPrice(price);
    const spare = 900n * USD - 1_000n * usd(0.2) - initialMargin(1_000n, price);
    const remove = async (amount: bigint) => {
      const enc = await env.encryptAmount(env.alice, amount);
      await env.house.write.removeCollateral([id, enc.externalEuint64, enc.inputProof], { account: env.alice.account });
    };
    await remove(spare + 1n);
    assert.equal((await env.reveal(id, env.alice)).collateral, 900n * USD);
    await remove(spare);
    assert.equal((await env.reveal(id, env.alice)).collateral, 900n * USD - spare);
    await remove(1n);
    assert.equal((await env.reveal(id, env.alice)).collateral, 900n * USD - spare);
  });

  void it('never lets unrealised gains be withdrawn as collateral', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 1_000n, 500n * USD);
    await env.setPrice(usd(3));
    await env.setPrice(usd(3.7));
    const enc = await env.encryptAmount(env.alice, 500n * USD + 1n);
    await env.house.write.removeCollateral([id, enc.externalEuint64, enc.inputProof], { account: env.alice.account });
    assert.equal((await env.reveal(id, env.alice)).collateral, 500n * USD);
  });

  void it('adds collateral from the free balance, and nothing when it is short', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 600n * USD);
    const { id } = await env.open(env.alice, false, 100n, 50n * USD);
    const free = await env.balanceOf(env.alice);
    for (const [amount, moved] of [[free + 1n, 0n], [200n * USD, 200n * USD]] as const) {
      const enc = await env.encryptAmount(env.alice, amount);
      await env.house.write.addCollateral([id, enc.externalEuint64, enc.inputProof], { account: env.alice.account });
      assert.equal((await env.reveal(id, env.alice)).collateral, 50n * USD + moved);
      assert.equal(await env.balanceOf(env.alice), free - moved);
    }
  });

  void it('voids orders that fail an encrypted check and moves no money', async () => {
    const env = await deploy({ pool: 2_600n * USD });
    await env.deposit(env.alice, 10_000n * USD);
    const cases: [string, bigint, bigint][] = [
      ['zero size', 0n, 100n * USD],
      ['above the size limit', 100_001n, 9_000n * USD],
      ['uint32 maximum', 4_294_967_295n, 9_000n * USD],
      ['collateral above balance', 100n, 10_001n * USD],
      ['uint64 maximum collateral', 100n, 2n ** 64n - 1n],
      ['no room left for the fee', 100n, 10_000n * USD],
      ['reserve above the free pool', 1_001n, 1_000n * USD],
    ];
    for (const [name, quantity, collateral] of cases) {
      const { id } = await env.open(env.alice, true, quantity, collateral);
      const p = await env.reveal(id, env.alice);
      assert.deepEqual([p.accepted, p.quantity, p.collateral, p.fee], [false, 0n, 0n, 0n], name);
      assert.equal(await env.balanceOf(env.alice), 10_000n * USD, name);
    }
    // The pool can back exactly 1,000 long units: 1,000 * (5.00 - 2.40).
    const { id } = await env.open(env.alice, true, 1_000n, 1_000n * USD);
    assert.equal((await env.reveal(id, env.alice)).accepted, true);
  });

  void it('accepts collateral callbacks only from the token, with known data', async () => {
    const env = await deploy();
    const handle = `0x${'11'.repeat(32)}` as Hex;
    const bob = env.bob.account.address;
    await rejectsWith(
      env.house.write.onConfidentialTransferReceived([bob, bob, handle, '0x'], { account: env.bob.account }),
      /OnlyCollateralToken/,
    );
    await env.shield(env.alice, 10n * USD);
    await assert.rejects(env.sendToHouse(env.alice, 10n * USD, await env.house.read.fundPoolData()));
    await assert.rejects(env.sendToHouse(env.alice, 10n * USD, '0x1234'));
    assert.equal(await env.tokenBalanceOf(env.alice), 10n * USD);
  });
});

void describe('Oracle', () => {
  void it('rejects unauthorised, out-of-range and excessive updates', async () => {
    const env = await deploy();
    await rejectsWith(env.oracle.write.reportPrice([Number(usd(2.5))], { account: env.bob.account }), /NotReporter/);
    await rejectsWith(env.oracle.write.reportPrice([0]), /InvalidPrice/);
    await rejectsWith(env.oracle.write.reportPrice([Number(usd(5)) + 1]), /InvalidPrice/);
    await rejectsWith(env.oracle.write.reportPrice([Number(usd(3.1))]), /DeviationTooLarge/);
    await env.oracle.write.setReporter([env.bob.account.address, true]);
    await env.oracle.write.reportPrice([Number(usd(2.5))], { account: env.bob.account });
    assert.equal(await env.currentPrice(), Number(usd(2.5)));
  });

  void it('lets anyone advance the simulation by a bounded step at a limited rate', async () => {
    const env = await deploy();
    for (let i = 0; i < 5; i++) {
      const before = await env.currentPrice();
      await env.networkHelpers.time.increase(31);
      await env.oracle.write.advanceSimulation({ account: env.bob.account });
      const after = await env.currentPrice();
      assert.ok(Math.abs(after - before) <= (before * 300) / 10_000 + 1);
    }
    await rejectsWith(env.oracle.write.advanceSimulation(), /UpdateTooSoon/);
  });

  void it('blocks trading and margin checks on a stale price', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    await env.networkHelpers.time.increase(Number(TERMS.maxPriceAge) + 1);
    await rejectsWith(env.open(env.alice, true, 10n, 40n * USD), /StalePrice/);
    await rejectsWith(env.house.write.checkMargin([id]), /StalePrice/);
  });

  void it('rejects an order if the benchmark moved after signing', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { handles, inputProof } = await env.encryptOrder(env.alice, true, 10n, 50n * USD);
    await env.setPrice(usd(2.41));
    await rejectsWith(
      env.house.write.openPosition([1n, Number(ENTRY), handles[0], handles[1], handles[2], inputProof], {
        account: env.alice.account,
      }),
      /PriceMoved/,
    );
  });
});

void describe('Lifecycle and access control', () => {
  void it('walks Created, Collateralised, Active, Matured, Settled, exactly once', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { id, hash } = await env.open(env.alice, true, 10n, 50n * USD);
    const statuses = async (h: Hex) =>
      (await houseLogs(env, h)).parsed.flatMap((l) => (l.eventName === 'PositionStatusChanged' ? [l.args.status] : []));
    assert.deepEqual(await statuses(hash), [1, 2, 3]);

    await rejectsWith(env.house.write.settlePosition([id]), /SettlementPriceNotFixed/);
    await rejectsWith(env.house.write.fixSettlementPrice([1n, 2n]), /MarketNotExpired/);
    await rejectsWith(env.house.write.rollMarket([1n]), /MarketNotExpired/);

    const { expiry } = await env.house.read.getMarket([1n]);
    await env.networkHelpers.time.increaseTo(expiry);
    assert.equal((await env.house.read.getPosition([id])).status, 4);
    assert.equal(await env.house.read.marketStatus([1n]), 1);
    await rejectsWith(env.open(env.alice, true, 10n, 40n * USD), /MarketExpired/);
    await rejectsWith(env.house.write.checkMargin([id]), /MarketExpired/);
    // A round from before expiry can never be the settlement price.
    await rejectsWith(env.house.write.fixSettlementPrice([1n, 2n]), /NotSettlementRound/);
    await env.oracle.write.reportPrice([Number(usd(2.5))]);
    await env.oracle.write.reportPrice([Number(usd(2.6))]);
    // Nor can a later round than the first one after expiry.
    await rejectsWith(env.house.write.fixSettlementPrice([1n, 4n]), /NotSettlementRound/);
    await env.house.write.fixSettlementPrice([1n, 3n], { account: env.bob.account });
    await rejectsWith(env.house.write.fixSettlementPrice([1n, 3n]), /SettlementPriceAlreadyFixed/);

    const settle = await env.house.write.settlePosition([id], { account: env.bob.account });
    assert.deepEqual(await statuses(settle), [4, 5]);
    assert.equal((await env.house.read.activityOf([id])).length, 2);
    const balance = await env.balanceOf(env.alice);
    await rejectsWith(env.house.write.settlePosition([id]), /PositionNotActive/);
    await rejectsWith(env.house.write.checkMargin([id]), /PositionNotActive/);
    assert.equal(await env.balanceOf(env.alice), balance);
  });

  void it('lets only the owner close, once, before expiry and at the price they saw', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    const other = await env.open(env.alice, true, 10n, 50n * USD);
    const close = (wallet: typeof env.alice, position = id, price = ENTRY) =>
      env.house.write.closePosition([position, Number(price)], { account: wallet.account });
    await rejectsWith(close(env.bob), /NotPositionOwner/);
    await rejectsWith(close(env.owner), /NotPositionOwner/);
    await rejectsWith(close(env.alice, id, ENTRY + 1n), /PriceMoved/);
    await close(env.alice);
    await rejectsWith(close(env.alice), /PositionNotActive/);
    await rejectsWith(env.house.write.checkMargin([id]), /PositionNotActive/);
    await env.networkHelpers.time.increase(7 * 3600);
    await rejectsWith(close(env.alice, other.id), /StalePrice/);
    await env.expireAt(ENTRY);
    await rejectsWith(close(env.alice, other.id), /MarketExpired/);
    await rejectsWith(env.house.write.settlePosition([id]), /PositionNotActive/);
    await env.house.write.settlePosition([other.id]);
    assert.equal(await env.house.read.unsettledPositions(), 0n);
  });

  void it('rolls an expired market once, on the same terms', async () => {
    const env = await deploy();
    await env.networkHelpers.time.increase(31 * Number(DAY));
    await env.house.write.rollMarket([1n], { account: env.bob.account });
    const [first, second] = [await env.house.read.getMarket([1n]), await env.house.read.getMarket([2n])];
    assert.equal(first.successor, 2n);
    assert.deepEqual(first.params, second.params);
    assert.equal(second.expiry - second.openedAt, TERMS.duration);
    await rejectsWith(env.house.write.rollMarket([1n]), /MarketAlreadyRolled/);
  });

  void it('rejects invalid market configuration', async () => {
    const env = await deploy();
    const invalid = [
      { duration: 0n }, { duration: 367n * DAY }, { maxPriceAge: 0n }, { maxQuantity: 0 }, { initialMarginBps: 10_001 },
      { maintenanceMarginBps: 0 }, { maintenanceMarginBps: 2_000 }, { liquidationFeeBps: 1_000 }, { feeBps: 1_000 },
      { resource: '' }, { oracle: zeroAddress }, { oracle: env.bob.account.address },
    ];
    for (const change of invalid) {
      await rejectsWith(env.house.write.openMarket([{ ...env.terms, ...change }]), /InvalidMarketParams/);
    }
  });

  void it('restricts owner functions, position owners and unknown ids', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    const as = { account: env.bob.account };
    await rejectsWith(env.house.write.openMarket([env.terms], as), /OwnableUnauthorizedAccount/);
    await rejectsWith(env.house.write.setOpeningPaused([true], as), /OwnableUnauthorizedAccount/);
    await rejectsWith(env.house.write.withdrawPool(as), /OwnableUnauthorizedAccount/);
    await rejectsWith(env.oracle.write.setReporter([env.bob.account.address, true], as), /OwnableUnauthorizedAccount/);
    const enc = await env.encryptAmount(env.bob, 1n);
    await rejectsWith(env.house.write.removeCollateral([id, enc.externalEuint64, enc.inputProof], as), /NotPositionOwner/);
    await rejectsWith(env.house.write.addCollateral([id, enc.externalEuint64, enc.inputProof], as), /NotPositionOwner/);
    await rejectsWith(env.house.write.checkMargin([99n]), /UnknownPosition/);
    await rejectsWith(env.house.read.getMarket([0n]), /UnknownMarket/);
  });

  void it('pauses opening only, and holds the pool while positions are outstanding', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 100n * USD);
    const { id } = await env.open(env.alice, true, 10n, 50n * USD);
    await env.house.write.setOpeningPaused([true]);
    await rejectsWith(env.open(env.alice, true, 10n, 40n * USD), /OpeningIsPaused/);
    await rejectsWith(env.house.write.withdrawPool(), /PositionsOutstanding/);
    await env.withdraw(env.alice, 1n * USD);
    assert.equal(await env.tokenBalanceOf(env.alice), 1n * USD);
    await env.expireAt(usd(2.5));
    await env.house.write.settlePosition([id]);
    await env.house.write.withdrawPool();
  });

  void it('blocks reentrancy from a malicious collateral token', async () => {
    const env = await deploy({ pool: 0n });
    const token = await env.viem.deployContract('ReentrantToken');
    const house = await env.viem.deployContract('ObsuraClearinghouse', [env.owner.account.address, token.address]);
    await token.write.arm([house.address]);
    const enc = await env.fhevm.helpers.encryptUint64({
      value: 1n, contractAddress: house.address, userAddress: env.alice.account.address,
    });
    await rejectsWith(
      house.write.withdraw([enc.externalEuint64, enc.inputProof], { account: env.alice.account }),
      /ReentrancyGuardReentrantCall/,
    );
    assert.equal(getAddress(await house.read.collateralToken()), getAddress(token.address));
  });

  void it('stays inside the live BNB testnet HCU limits', async () => {
    const env = await deploy();
    await env.deposit(env.alice, 1_000n * USD);
    const { id, hash } = await env.open(env.alice, true, 100n, 100n * USD);
    const removal = await env.encryptAmount(env.alice, 1n);
    const hashes: Record<string, Hex> = {
      openPosition: hash,
      checkMargin: await env.house.write.checkMargin([id]),
      removeCollateral: await env.house.write.removeCollateral([id, removal.externalEuint64, removal.inputProof], {
        account: env.alice.account,
      }),
    };
    hashes.closePosition = await env.house.write.closePosition([id, Number(ENTRY)], { account: env.alice.account });
    const held = await env.open(env.alice, true, 100n, 100n * USD);
    await env.expireAt(usd(2.5));
    hashes.settlePosition = await env.house.write.settlePosition([held.id]);
    for (const [name, tx] of Object.entries(hashes)) {
      const { gasUsed } = await env.publicClient.getTransactionReceipt({ hash: tx });
      const hcu = await env.fhevm.computeTransactionHCU(tx);
      console.log(`      ${name}: ${gasUsed} gas, ${hcu.globalHCU} HCU, depth ${hcu.maxHCUDepth}`);
      assert.ok(hcu.globalHCU <= 20_000_000 && hcu.maxHCUDepth <= 5_000_000);
    }
  });
});
