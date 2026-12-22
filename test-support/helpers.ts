import assert from 'node:assert/strict';

import { network } from 'hardhat';
import { getAddress, parseEventLogs, zeroHash, type Address, type Hex } from 'viem';

export const USD = 1_000_000n;
export const usd = (value: number) => BigInt(Math.round(value * 1e6));
export const DAY = 86_400n;

export const FLOOR = usd(1);
export const CAP = usd(5);
export const ENTRY = usd(2.4);
export const POOL = 500_000n * USD;

export const TERMS = {
  resource: 'NVIDIA H100',
  unit: 'GPU hour',
  quoteCurrency: 'USD',
  duration: 30n * DAY,
  maxPriceAge: 6n * 3600n,
  maxQuantity: 100_000,
  initialMarginBps: 2_000,
  maintenanceMarginBps: 1_000,
  feeBps: 5,
  liquidationFeeBps: 100,
} as const;

const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
export const perUnit = (price: bigint, bps: number) => (price * BigInt(bps) + 9_999n) / 10_000n;

/** Plaintext reference model, written from the documented formulas and independent of the Solidity. */
export function expectValuation(p: { isLong: boolean; quantity: bigint; collateral: bigint }, entry: bigint, price: bigint) {
  const signed = p.quantity * (p.isLong ? price - entry : entry - price);
  return { pnl: signed, equity: max(0n, p.collateral + signed) };
}
export const initialMargin = (quantity: bigint, price: bigint) => quantity * perUnit(price, TERMS.initialMarginBps);
export const maintenanceMargin = (quantity: bigint, price: bigint) => quantity * perUnit(price, TERMS.maintenanceMarginBps);
export const tradingFee = (quantity: bigint, price: bigint) => quantity * perUnit(price, TERMS.feeBps);
export const liquidationFee = (quantity: bigint, price: bigint, equity: bigint) =>
  min(quantity * perUnit(price, TERMS.liquidationFeeBps), equity);

export async function deploy(options: { pool?: bigint; terms?: Partial<typeof TERMS> } = {}) {
  const connection = await network.create();
  const { viem, fhevm, networkHelpers } = connection;
  const publicClient = await viem.getPublicClient();
  const [owner, alice, bob, carol] = await viem.getWalletClients();

  const usdc = await viem.deployContract('LocalUSDC');
  const token = await viem.deployContract('LocalConfidentialUSDC', [usdc.address]);
  const now = BigInt(await networkHelpers.time.latest());
  const oracle = await viem.deployContract('SimulatedBenchmarkOracle', [
    owner.account.address,
    'Simulated H100 rental index',
    Number(FLOOR),
    Number(CAP),
    [
      { price: Number(usd(2.3)), updatedAt: now - 3_600n },
      { price: Number(ENTRY), updatedAt: now },
    ],
  ]);
  const house = await viem.deployContract('ObsuraClearinghouse', [owner.account.address, token.address]);
  const terms = { ...TERMS, ...options.terms, oracle: oracle.address };
  await house.write.openMarket([terms]);

  type Wallet = typeof owner;

  async function shield(wallet: Wallet, amount: bigint) {
    for (let left = amount; left > 0n; left -= min(left, 1_000_000n * USD)) {
      await usdc.write.mint([wallet.account.address, min(left, 1_000_000n * USD)]);
    }
    await usdc.write.approve([token.address, amount], { account: wallet.account });
    await token.write.wrap([wallet.account.address, amount], { account: wallet.account });
  }

  async function sendToHouse(wallet: Wallet, amount: bigint, data: Hex) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: token.address,
      userAddress: wallet.account.address,
    });
    return token.write.confidentialTransferAndCall([house.address, enc.externalEuint64, enc.inputProof, data], {
      account: wallet.account,
    });
  }

  async function deposit(wallet: Wallet, amount: bigint) {
    await shield(wallet, amount);
    return sendToHouse(wallet, amount, '0x');
  }

  async function encryptOrder(wallet: Wallet, isLong: boolean, quantity: bigint, collateral: bigint) {
    const { encryptedValues, inputProof } = await fhevm.client.encryptValues({
      values: [
        { type: 'bool', value: isLong },
        { type: 'uint32', value: Number(quantity) },
        { type: 'uint64', value: collateral },
      ],
      contractAddress: house.address,
      userAddress: wallet.account.address,
    });
    return { handles: encryptedValues as unknown as Hex[], inputProof: inputProof as Hex };
  }

  async function currentPrice() {
    return (await oracle.read.getRound([await oracle.read.latestRoundId()])).price;
  }

  async function open(wallet: Wallet, isLong: boolean, quantity: bigint, collateral: bigint, marketId = 1n) {
    const { handles, inputProof } = await encryptOrder(wallet, isLong, quantity, collateral);
    const price = await currentPrice();
    const hash = await house.write.openPosition([marketId, price, handles[0], handles[1], handles[2], inputProof], {
      account: wallet.account,
    });
    return { id: await house.read.positionCount(), hash };
  }

  async function encryptAmount(wallet: Wallet, value: bigint) {
    return fhevm.helpers.encryptUint64({ value, contractAddress: house.address, userAddress: wallet.account.address });
  }

  async function withdraw(wallet: Wallet, amount: bigint) {
    const enc = await encryptAmount(wallet, amount);
    return house.write.withdraw([enc.externalEuint64, enc.inputProof], { account: wallet.account });
  }

  /** The SDK checks a permit against the computer's clock and the contract against the chain's, so it must predate both. */
  async function permit() {
    const now = Math.min(Math.floor(Date.now() / 1000), await networkHelpers.time.latest());
    return { validity: { startTimestamp: now - 60, durationDays: 365 } };
  }

  async function read64(handle: Hex, wallet: Wallet, contractAddress: Address = house.address) {
    if (handle === zeroHash) return 0n;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress,
      userAddress: wallet.account.address,
      options: await permit(),
    });
  }
  async function readBool(handle: Hex, wallet: Wallet) {
    return fhevm.helpers.decryptBool({
      ebool: handle,
      contractAddress: house.address,
      userAddress: wallet.account.address,
      options: await permit(),
    });
  }
  async function read32(handle: Hex, wallet: Wallet) {
    return BigInt(
      await fhevm.helpers.decryptUint32({
        euint32: handle,
        contractAddress: house.address,
        userAddress: wallet.account.address,
        options: await permit(),
      }),
    );
  }

  const balanceOf = async (wallet: Wallet) =>
    read64((await house.read.confidentialBalanceOf([wallet.account.address])) as Hex, wallet);
  const tokenBalanceOf = async (wallet: Wallet) =>
    read64((await token.read.confidentialBalanceOf([wallet.account.address])) as Hex, wallet, token.address);

  /** Decrypts every confidential field of a position as `wallet`. */
  async function reveal(id: bigint, wallet: Wallet) {
    const p = await house.read.getPosition([id]);
    const magnitude = await read64(p.pnl as Hex, wallet);
    return {
      accepted: await readBool(p.accepted as Hex, wallet),
      isLong: await readBool(p.isLong as Hex, wallet),
      quantity: await read32(p.quantity as Hex, wallet),
      notional: await read64(p.notional as Hex, wallet),
      collateral: await read64(p.collateral as Hex, wallet),
      fee: await read64(p.fee as Hex, wallet),
      pnl: (await readBool(p.pnlIsProfit as Hex, wallet)) ? magnitude : -magnitude,
      equity: await read64(p.equity as Hex, wallet),
      maintenanceMargin: await read64(p.maintenanceMargin as Hex, wallet),
      liquidated: await readBool(p.liquidated as Hex, wallet),
      payout: await read64(p.payout as Hex, wallet),
    };
  }

  async function setPrice(target: bigint) {
    // The reporter is limited to 25% per round, so larger moves take several rounds.
    for (;;) {
      const current = BigInt(await currentPrice());
      if (current === target) return;
      const step = (current * 2_500n) / 10_000n;
      const next = target > current ? min(target, current + step) : max(target, current - step);
      await oracle.write.reportPrice([Number(next)]);
    }
  }

  /** Expires the market, publishes `price` as the first round after expiry, and fixes it. */
  async function expireAt(price: bigint, marketId = 1n) {
    const { expiry } = await house.read.getMarket([marketId]);
    await networkHelpers.time.increaseTo(expiry);
    await oracle.write.reportPrice([Number(price)]);
    await house.write.fixSettlementPrice([marketId, await oracle.read.latestRoundId()]);
  }

  if (options.pool !== 0n) {
    await shield(owner, options.pool ?? POOL);
    await sendToHouse(owner, options.pool ?? POOL, await house.read.fundPoolData());
  }

  return {
    ...connection, publicClient, owner, alice, bob, carol, usdc, token, oracle, house, terms,
    shield, sendToHouse, deposit, open, encryptOrder, encryptAmount, withdraw, balanceOf, tokenBalanceOf,
    reveal, permit, read64, setPrice, expireAt, currentPrice,
  };
}

export type Env = Awaited<ReturnType<typeof deploy>>;

export async function houseLogs(env: Env, hash: Hex) {
  const receipt = await env.publicClient.getTransactionReceipt({ hash });
  const house = getAddress(env.house.address);
  const raw = receipt.logs.filter((log) => getAddress(log.address) === house);
  return { receipt, raw, parsed: parseEventLogs({ abi: env.house.abi, logs: raw }) };
}

export async function rejectsWith(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (error: Error) => {
    assert.match(`${error.message}\n${String((error as { cause?: unknown }).cause ?? '')}`, pattern);
    return true;
  });
}
