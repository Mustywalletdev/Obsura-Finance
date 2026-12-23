# Obsura Finance

[![Checks](https://github.com/mustywalletdev/obsura-finance/actions/workflows/checks.yml/badge.svg)](https://github.com/mustywalletdev/obsura-finance/actions/workflows/checks.yml)

Obsura lets AI companies hedge the price of GPU time without showing rivals how much compute they need. It has futures markets on the rental price of four NVIDIA GPUs, on AI tokens and on US electricity, where the direction, size, collateral and result of every trade stay encrypted. It runs on BNB Smart Chain testnet contracts that compute on encrypted values with [Zama FHEVM](https://docs.zama.org/protocol).

> **Status.** The contracts, tests and web app are complete. The contracts are deployed on BNB testnet and the app is connected to them. [What has been verified](#what-has-been-verified) says exactly what ran where. Every price is simulated, the collateral is a mock token, and nothing here has been audited.

**Site:** https://obsura-finance.pages.dev · **App:** https://obsura-finance.pages.dev/app/ · **Try to read a live trade:** https://obsura-finance.pages.dev/app/#/try

**Contracts on BNB testnet:**

| Contract | Address | Verified source |
|---|---|---|
| ObsuraClearinghouse | [`0x25aa48b4c82ef6ed19f6067f2424cdef245b7c8c`](https://testnet.bscscan.com/address/0x25aa48b4c82ef6ed19f6067f2424cdef245b7c8c) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x25aa48b4c82ef6ed19f6067f2424cdef245b7c8c) |
| Simulated price, NVIDIA H100 | [`0x50f3d1F8A6f9a0C1E26fFEd8AD5cb0b5F4a628Cc`](https://testnet.bscscan.com/address/0x50f3d1F8A6f9a0C1E26fFEd8AD5cb0b5F4a628Cc) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x50f3d1F8A6f9a0C1E26fFEd8AD5cb0b5F4a628Cc) |
| Simulated price, NVIDIA H200 | [`0x7D347c9592E497598ed4B2a490d77f0aB0dd9269`](https://testnet.bscscan.com/address/0x7D347c9592E497598ed4B2a490d77f0aB0dd9269) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x7D347c9592E497598ed4B2a490d77f0aB0dd9269) |
| Simulated price, NVIDIA B200 | [`0x6a4bC50aebD0C889A709315d294F8Cd580142b1c`](https://testnet.bscscan.com/address/0x6a4bC50aebD0C889A709315d294F8Cd580142b1c) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x6a4bC50aebD0C889A709315d294F8Cd580142b1c) |
| Simulated price, NVIDIA A100 | [`0x923555BDe50B0B51612ABfA5838505C27D9d6a1F`](https://testnet.bscscan.com/address/0x923555BDe50B0B51612ABfA5838505C27D9d6a1F) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x923555BDe50B0B51612ABfA5838505C27D9d6a1F) |
| Simulated price, AI tokens | [`0xAf45e1393de3B6D17c1b358b0B969C81175b37b9`](https://testnet.bscscan.com/address/0xAf45e1393de3B6D17c1b358b0B969C81175b37b9) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0xAf45e1393de3B6D17c1b358b0B969C81175b37b9) |
| Simulated price, US electricity | [`0x7Fd50990191a511b83F731E3D3c1DBf4047329c2`](https://testnet.bscscan.com/address/0x7Fd50990191a511b83F731E3D3c1DBf4047329c2) | [Sourcify](https://sourcify.dev/server/repo-ui/97/0x7Fd50990191a511b83F731E3D3c1DBf4047329c2) |

## Start in 3 steps

The app walks you through these at [Start in 3 steps](https://obsura-finance.pages.dev/app/#/start).

1. **Get test BNB** for gas from [BNB Chain's faucet](https://www.bnbchain.org/en/testnet-faucet). It may ask your wallet to hold a little real BNB. [QuickNode](https://faucet.quicknode.com/binance-smart-chain/bnb-testnet) and [Chainstack](https://chainstack.com/bnb-faucet/) also run faucets.
2. **Add test funds.** On the Funds page, get $10,000 of test USDC, shield it, then deposit it.
3. **Open a private position.** Then decrypt it in Portfolio, and try to read someone else's.

## Problem and solution

AI companies and GPU operators carry real exposure to compute prices. A futures position would hedge it, but on a public chain the hedge itself is a disclosure: competitors can read how much capacity a company depends on, how much margin it has and where it gets liquidated.

Obsura keeps the contract terms and prices public, and encrypts what belongs to the trader. The chain still enforces margin, liquidation and settlement, because those checks run on ciphertext.

What a rival can read about one trade:

| | Market with public positions | Obsura |
|---|---|---|
| Long or short | Visible | Hidden |
| Size | Visible | Hidden |
| Collateral | Visible | Hidden |
| Liquidation price | Visible | Hidden |
| Profit or loss | Visible | Hidden |
| Wallet address | Visible | Visible |
| Time and entry price | Visible | Visible |

## The markets

| Market | Contract unit | Price limits | Largest position |
|---|---|---|---|
| NVIDIA H100 | 1 GPU hour | $1.00 to $5.00 | 5,000 GPU hours |
| NVIDIA H200 | 1 GPU hour | $1.50 to $8.50 | 5,000 GPU hours |
| NVIDIA B200 | 1 GPU hour | $2.50 to $14.00 | 2,500 GPU hours |
| NVIDIA A100 | 1 GPU hour | $0.40 to $3.00 | 5,000 GPU hours |
| AI tokens | 1 million tokens | $0.50 to $5.00 | 5,000 million tokens |
| US electricity | 1 MWh | $15.00 to $120.00 | 250 MWh |

Every price is simulated. Starting prices are round numbers chosen for the demo and do not come from any index or provider. All markets share one clearing pool and these terms:

| | |
|---|---|
| Settlement | Cash, in cUSDC. Nothing physical is delivered or reserved |
| Settlement price | First benchmark round published at or after expiry |
| Initial / maintenance margin | 20% / 10% of notional |
| Opening / liquidation fee | 0.05% / 1% of notional |
| Closing early | At the current price, by the owner only, with no fee |
| Series | 90 days, plus a 1-hour H100 series for demonstrations |

```
notional  = quantity × price
PnL       = quantity × (price − entry)      long
          = quantity × (entry − price)      short
equity    = max(0, collateral + PnL)
liquidate when equity < quantity × price × 10%
```

Prices and dollar amounts use 6 decimals. Quantity and price are both 32-bit, so their product always fits in 64 bits and PnL is exact. Only the public per-unit margin and fee are rounded, always up.

**Every gain is reserved in advance.** The counterparty is a confidential clearing pool funded by the operator. When a position opens, the contract reserves the most it could gain inside the price bounds. A loss is capped at the position's collateral. Winners are therefore always covered and there is no bad debt. The cost is capital efficiency: the pool must hold far more than it is likely to pay.

A trader can close early or hold to expiry. Closing pays out the same equity as settlement would at that price. Anyone can see that a position closed, when and at what price. Its size and result stay encrypted, and closing a liquidated or rejected position looks the same.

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

A position moves through **Created → Collateralised → Active**, all in the opening transaction. It then ends as **Closed** if its owner closes it early, or as **Matured → Settled** after expiry.

1. **Shield and deposit.** Mock USDC is wrapped into Zama's `cUSDCMock`, then sent to the clearinghouse as an encrypted transfer.
2. **Open.** The browser encrypts direction, quantity and collateral. The contract checks size, margin, balance and pool capacity under FHE.
3. **Check margin.** Anyone can call `checkMargin`. It recomputes PnL, equity and maintenance margin, and liquidates if needed.
4. **Close.** The owner can close at the latest price before expiry. The transaction fails if the price has changed since they saw it.
5. **Settle.** After expiry anyone can fix the settlement price and settle a position into its owner's encrypted balance.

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
- **Access:** encrypted inputs are bound to the sender and contract, so another wallet cannot replay them. Only a position's owner can change its collateral or close it. Every function that moves collateral is protected against reentrancy.

## What has been verified

| Check | Where | Result |
|---|---|---|
| 42 contract tests: financial, accounting, confidentiality, security, keeper | Local FHEVM, mock encryption | Pass |
| Full lifecycle script with three wallets | Local FHEVM, mock encryption | Pass |
| Full lifecycle in the web app with two wallets, including operator controls | Local FHEVM, mock encryption | Pass |
| Every screen from 320px to 2560px, light and dark: overflow, touch targets, automated WCAG 2.1 AA rules | Local FHEVM, mock encryption | Pass |
| Real encryption and input proofs, from Node and from the browser | Zama's BNB testnet relayer | Pass |
| Full lifecycle, from deployment to settlement, with those real proofs | Simulated on live BNB testnet state with `eth_simulateV1`. Nothing broadcast | Pass |
| Order replayed by another wallet | Same simulation | Rejected |
| Unrelated wallet decrypting a `cUSDCMock` balance it does not own | Zama SDK checking the ACL on BNB testnet | Refused |
| Deployment to BNB testnet | BNB testnet, clearinghouse `0x25aa48b4c82ef6ed19f6067f2424cdef245b7c8c` | Pass |
| Full lifecycle with real transactions: deposit, open, margin check, settle, close early, withdraw | BNB testnet, `npm run e2e:testnet` | Pass |
| Keeper publishing a price on its own schedule | Cloudflare Worker, BNB testnet | Pass |
| Contract source matches the deployed code | Sourcify, exact match for all seven contracts | Pass |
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
KEEPER_PRIVATE_KEY=0x... npm --prefix web run deploy:keeper   # keeper. The key is stored as a secret and only needed once
```

`npm run open:testnet` opens another series (`MARKET_DAYS=90 MARKET_RESOURCE="NVIDIA B200"`), and `npm run verify:testnet` publishes the contract source. Verification on BscScan also needs `ETHERSCAN_API_KEY`.

## Keeper

`keeper/` is a Cloudflare Worker that runs every 10 minutes and sends at most one transaction. It advances the simulated price of each live market every 4 hours, fixes the settlement price of expired series, checks margin on every open position once a day and settles positions a day after expiry.

Everything it does is open to anyone, so its wallet holds gas money and no role. It checks every position on the same schedule, so a check says nothing about that position's margin. If it stops, anyone can do the same from the app.

## Screens

| Screen | What you do there |
|---|---|
| Market | Choose a market, read its price and series, publish a price, fix a settlement price |
| Trade | Open a long or short |
| Portfolio | Decrypt your positions. Open one to update PnL, change collateral, close or settle |
| Funds | Get test USDC, shield, deposit, withdraw, unshield |
| Protocol | See what is private, the limits and the contract addresses |
| Start in 3 steps | Get test BNB and funds, and open a first position. Linked from Market |
| Try to read a trade | See what the chain shows about someone else's position, who may decrypt it, and what happens when you try. Linked from Protocol |
| Operator tools | Pause trading, manage the pool, open series, choose price reporters. Linked from Protocol |

Ctrl K or ⌘ K searches all of these and jumps to a position by number.

## Stack

Solidity 0.8.28, `@fhevm/solidity` 0.14, OpenZeppelin Confidential Contracts, Hardhat 3, viem, `@zama-fhe/sdk` 3.10, React 19, wagmi 3, Vite 8, Radix UI, Playwright.

```
contracts/      clearinghouse, simulated oracle, fixed-point maths, local test tokens
test/           financial, accounting, confidentiality and protocol tests
scripts/        deployment, source verification, scripted lifecycle, testnet rehearsal
keeper/         scheduled price updates, margin checks and settlements
web/            web app, with browser tests in e2e, the public site in site and publishing in deploy
```

## Known limitations

- One collateral token, and a single operator-funded pool that backs every market.
- The benchmark is simulated. Its random step is predictable, and with early closing a trader could profit from that at the pool's expense. It must not be used with real value.
- If a real price left its market's limits, the oracle could not publish it.
- One keeper runs the scheduled margin checks, once a day per position. A fast market would need them after every price.
- Local tests use Zama's mock encryption. They prove the logic and permissions, not the cryptography.

## Path to mainnet

None of this has started.

- **Real prices.** Contracts read prices through [`IBenchmarkOracle`](contracts/interfaces/IBenchmarkOracle.sol), so a real source replaces the simulation without changing the clearinghouse. For GPUs, the candidates are the published rental indices from [Ornn](https://data.ornn.com/markets) and [Silicon Data](https://www.silicondata.com/products/silicon-index). Ornn's [terms](https://data.ornn.com/terms) require written permission for this use, and Obsura has no agreement with either. AI tokens and electricity need sources of their own. Several independent signers would publish each value, and a stale or missing one already stops trading.
- **Security.** An outside audit of the contracts, with the fixes checked by the auditor.
- **Pool funding.** The operator funds the pool today. Mainnet needs outside liquidity, with position limits sized to it.
- **Operator control.** Today one key can pause new positions, open series and withdraw the pool once every position has settled. It should become a shared wallet with a public delay.
- **Zama on mainnet.** The contracts need Zama's coprocessor and key network on the target chain, and a budget for their fees.

## License

[MIT](LICENSE)
