# Obsura Finance

Confidential futures on the price of GPU compute. Obsura lets a trader go long or short the hourly rental price of an NVIDIA H100 without publishing the direction, size, collateral or result of the trade. It runs on BNB Smart Chain testnet contracts that compute on encrypted values with [Zama FHEVM](https://docs.zama.org/protocol).

> **Status.** The contracts, tests and web app are complete. The contracts are deployed on BNB testnet and the app is connected to them. [What has been verified](#what-has-been-verified) says exactly what ran where. The benchmark is simulated, the collateral is a mock token, and nothing here has been audited.

**Site:** https://obsura-finance.pages.dev · **App:** https://obsura-finance.morrow-app.workers.dev

**Contracts on BNB testnet:** [ObsuraClearinghouse](https://testnet.bscscan.com/address/0xb52d240383fa6af09221543a74ba09ddae03bf0f) · [SimulatedBenchmarkOracle](https://testnet.bscscan.com/address/0x8929a52a4bd3a7fea50b0686d00e093825567cdd)

## Problem and solution

AI companies and GPU operators carry real exposure to compute prices. A futures position would hedge it, but on a public chain the hedge itself is a disclosure: competitors can read how much capacity a company depends on, how much margin it has and where it gets liquidated.

Obsura keeps the contract terms and prices public, and encrypts what belongs to the trader. The chain still enforces margin, liquidation and settlement, because those checks run on ciphertext.

## The market

| | |
|---|---|
| Underlying | NVIDIA H100 rental benchmark, USD per GPU hour (simulated) |
| Contract unit | 1 GPU hour, whole units |
| Settlement | Cash, in cUSDC. No GPU capacity is delivered or reserved |
| Settlement price | First benchmark round published at or after expiry |
| Price bounds | $1.00 to $5.00 |
| Initial / maintenance margin | 20% / 10% of notional |
| Opening / liquidation fee | 0.05% / 1% of notional |
| Largest position | 5,000 GPU hours |
| Series | 30 days, plus a 1-hour series for demonstrations |

```
notional  = quantity × price
PnL       = quantity × (price − entry)      long
          = quantity × (entry − price)      short
equity    = max(0, collateral + PnL)
liquidate when equity < quantity × price × 10%
```

Prices and dollar amounts use 6 decimals. Quantity and price are both 32-bit, so their product always fits in 64 bits and PnL is exact. Only the public per-unit margin and fee are rounded, always up.

**Every gain is reserved in advance.** The counterparty is a confidential clearing pool funded by the operator. When a position opens, the contract reserves the most it could gain inside the price bounds. A loss is capped at the position's collateral. Winners are therefore always covered and there is no bad debt. The cost is capital efficiency: the pool must hold far more than it is likely to pay.

There is no early close. A trader holds to expiry, or opens an opposite position.

## How it works

```mermaid
flowchart TB
  subgraph browser["Trader's browser"]
    UI["Obsura web app"]
    SDK["Zama SDK<br/>encrypts inputs, decrypts own values"]
    UI <--> SDK
  end

  subgraph bnb["BNB Smart Chain testnet"]
    USDC["Mock USDC<br/>public balances"]
    CUSDC["cUSDCMock, ERC-7984<br/>encrypted balances"]
    CH["ObsuraClearinghouse<br/>margin, PnL, liquidation, settlement"]
    OR["SimulatedBenchmarkOracle<br/>public prices"]
    HOST["Zama host contracts<br/>FHEVMExecutor · InputVerifier · ACL"]
    USDC -- "shield / unshield (public amount)" --> CUSDC
    CUSDC <-- "deposit / withdraw (encrypted amount)" --> CH
    OR -- "price" --> CH
    CH -- "FHE operations, access grants" --> HOST
  end

  subgraph zama["Zama Protocol testnet"]
    RL["Relayer"]
    CO["Coprocessor<br/>computes on ciphertext"]
    KMS["Key management network<br/>threshold decryption"]
    RL --> CO
    RL --> KMS
  end

  SDK -- "ciphertext and proof" --> RL
  UI -- "transactions carrying encrypted handles" --> CH
  HOST -- "events" --> CO
  KMS -. "checks who may decrypt" .-> HOST
  SDK -- "signed decryption request" --> RL
```

A position moves through **Created → Collateralised → Active → Matured → Settled**. The first three happen in the opening transaction, and the last two in the settlement transaction.

1. **Shield and deposit.** Mock USDC is wrapped into Zama's `cUSDCMock`, then sent to the clearinghouse as an encrypted transfer.
2. **Open.** The browser encrypts direction, quantity and collateral. The contract checks size, margin, balance and pool capacity under FHE.
3. **Check margin.** Anyone can call `checkMargin`. It recomputes PnL, equity and maintenance margin, and liquidates if needed.
4. **Settle.** After expiry anyone can fix the settlement price and settle a position into its owner's encrypted balance.

### FHE in the contract

| Purpose | Operations |
|---|---|
| Accept encrypted inputs with proofs | `fromExternal` |
| Notional, PnL, margins, fees, balances | `mul`, `add`, `sub`, `min` |
| Margin, balance, capacity and breach checks | `lt`, `le`, `gt`, `ge`, `and`, `or`, `not` |
| Apply an outcome without branching on it | `select` |
| Decide who can decrypt | `allow`, `allowThis`, `allowTransient` |

Position values and account balances are granted to the contract and the trader only. The contract never requests public decryption of them.

**Failures stay private.** A revert would tell observers that a hidden check failed. An order that fails an encrypted check is recorded with size zero and moves no money; only the trader can decrypt that it was not accepted. Liquidation works the same way: `checkMargin` emits the same event and leaves the same public status whether or not the position was liquidated.

## What is public and what is confidential

| Confidential | Public |
|---|---|
| Direction and quantity | Wallet address, and that it opened a position |
| Notional at entry | Series and entry benchmark |
| Position collateral and later changes to it | When each action happened |
| Deposits to and withdrawals from Obsura | Amounts shielded from or unshielded to plain USDC |
| Free balance | Benchmark prices, contract terms, expiry |
| PnL, equity, maintenance margin | That a margin check ran, and at what price |
| Whether an order was accepted, or a position liquidated | Lifecycle status |
| Fee and settlement payout | Settlement price |

The web app decrypts only when the trader signs a request. Clear values and decryption keys stay in the tab's memory. SDK telemetry is off and the app has no analytics.

### What an observer can still infer

- **This is not anonymity.** Addresses, timing and activity are visible. Shielding an amount right before opening a position hints at its size.
- **Pool capacity is a one-bit probe.** A trader who submits very large orders can learn from their own accept/reject result roughly how much free liquidity the pool has.
- **The operator learns the aggregate result.** The pool can be withdrawn only when no positions are outstanding. Its balance then reveals the combined result of all traders. With one trader, that is their result.
- **Trust in Zama's testnet.** Confidentiality depends on its coprocessor and key management network.

## Protections

- **Oracle:** prices must be inside the bounds, move at most 25% per round and come from the reporter. Anyone can advance the simulation by a step of up to 3%, at most every 30 seconds. Trading and margin checks reject prices older than 6 hours.
- **Settlement:** it cannot happen before expiry, the price is fixed once from a deterministic round, and each position settles once.
- **Liquidation:** a repeat check on a liquidated position changes nothing.
- **Access:** encrypted inputs are bound to the sender and contract, so another wallet cannot replay them. Only a position's owner can change its collateral. Every function that moves collateral is protected against reentrancy.

## What has been verified

| Check | Where | Result |
|---|---|---|
| 35 contract tests: financial, accounting, confidentiality, security | Local FHEVM, mock encryption | Pass |
| Full lifecycle script with three wallets | Local FHEVM, mock encryption | Pass |
| Full lifecycle in the web app with two wallets, including operator controls | Local FHEVM, mock encryption | Pass |
| Every screen from 320px to 2560px, light and dark: overflow, touch targets, automated WCAG 2.1 AA rules | Local FHEVM, mock encryption | Pass |
| Real encryption and input proofs, from Node and from the browser | Zama's BNB testnet relayer | Pass |
| Full lifecycle, from deployment to settlement, with those real proofs | Simulated on live BNB testnet state with `eth_simulateV1`. Nothing broadcast | Pass |
| Order replayed by another wallet | Same simulation | Rejected |
| Unrelated wallet decrypting a `cUSDCMock` balance it does not own | Zama SDK checking the ACL on BNB testnet | Refused |
| Deployment to BNB testnet | BNB testnet, clearinghouse `0xb52d240383fa6af09221543a74ba09ddae03bf0f` | Pass |
| Full lifecycle with real transactions: deposit, open, margin check, settle, withdraw | BNB testnet, `npm run e2e:testnet` | Pass |
| Owner decrypting a position through Zama's real key network. The operator and an unrelated wallet were refused | BNB testnet | Pass |

The accounting tests run random trades against a plaintext model and check after each that the token balance equals user balances, collateral, reserves and the free pool combined.

The largest transaction, opening a position, uses 4.03M homomorphic complexity units at a depth of 1.25M. BNB testnet allows 20M and 5M.

## Run it

Requires Node 22.23.4 or later.

```bash
npm install && npm --prefix web install
npm test                      # contract tests

npm run node                  # terminal 1: local chain
npm run deploy:local          # terminal 2: contracts, market and pool
npm run web                   # web app against the local chain
npm run e2e:local             # scripted lifecycle

npm run rehearse:testnet      # lifecycle on live BNB testnet state, no funds needed
npm --prefix web test         # browser tests. Stop the local chain first, they start their own
```

The browser tests need Chromium. Install it once with `cd web && npx playwright install chromium`.

To deploy to BNB testnet, use a throwaway wallet with about 0.02 tBNB. The script records the addresses in `web/src/deployments.json`, which the web app reads.

```bash
export DEPLOYER_PRIVATE_KEY=0x...
npm run deploy:testnet
TRADER_PRIVATE_KEY=0x... npm run e2e:testnet
npm run web:build
```

### Publish

The public site runs on Cloudflare Pages and the app on a Cloudflare Worker, with its larger files in Workers KV. Deploy the app again after deploying the contracts, so it picks up their addresses.

```bash
export CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...   # needs Pages, Workers Scripts and Workers KV edit access
npm --prefix web run deploy         # app
npm --prefix web run deploy:site    # public site
```

## Screens

| Screen | What you do there |
|---|---|
| Market | Read the price and series, publish a price, fix a settlement price |
| Trade | Open a long or short |
| Portfolio | Decrypt your positions. Open one to update PnL, change collateral or settle |
| Funds | Get test USDC, shield, deposit, withdraw, unshield |
| Protocol | See what is private, the limits and the contract addresses |
| Operator tools | Pause trading, manage the pool, open series, choose price reporters. Linked from Protocol |

Ctrl K or ⌘ K searches all of these and jumps to a position by number.

## Stack

Solidity 0.8.28, `@fhevm/solidity` 0.14, OpenZeppelin Confidential Contracts, Hardhat 3, viem, `@zama-fhe/sdk` 3.10, React 19, wagmi 3, Vite 8, Radix UI, Playwright.

```
contracts/      clearinghouse, simulated oracle, fixed-point maths, local test tokens
test/           financial, accounting, confidentiality and protocol tests
scripts/        deployment, scripted lifecycle, testnet rehearsal
web/            web app, with browser tests in e2e, the public site in site and publishing in deploy
```

## Known limitations

- One underlying, one collateral token and a single operator-funded pool.
- The benchmark is simulated. Its random step is predictable, so it must not be used with real value.
- If the real price left the $1.00 to $5.00 range, the oracle could not publish it.
- `checkMargin` must be called by someone. No keeper is included.
- Local tests use Zama's mock encryption. They prove the logic and permissions, not the cryptography.
