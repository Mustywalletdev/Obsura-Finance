import { Info, LockOpen } from 'lucide-react';
import { useState } from 'react';
import type { Address, Hex } from 'viem';
import { useAccount } from 'wagmi';

import { client, house, token, usdc, useAction, useFunds } from '../chain';
import { ActionStatus, AmountForm, ConnectPrompt, FieldError, LoadError, PageSkeleton, Private, Public, Sealed } from '../components/ui';
import { isLocal } from '../config';
import { formatBalance, parseUsd } from '../format';
import { useReveal } from '../reveal';

const check = (text: string, available: bigint | undefined, where: string) => {
  const amount = parseUsd(text);
  if (amount === undefined || amount === 0n) return 'Enter an amount above zero, such as 250.00.';
  if (available !== undefined && amount > available) return `You have ${formatBalance(available)} in ${where}. Enter that or less.`;
};

/** First transactions of unshields that have not finished, oldest first. Their hashes are public, so they may outlive the tab. */
function useUnfinishedUnshields(account: Address | undefined) {
  const key = `obsura.unshield.${account}`;
  const read = () => (localStorage.getItem(key)?.split(',') ?? []) as Hex[];
  const [, changed] = useState(0);
  const write = (hashes: Hex[]) => {
    if (hashes.length) localStorage.setItem(key, hashes.join());
    else localStorage.removeItem(key);
    changed((n) => n + 1);
  };
  return {
    waiting: read()[0] as Hex | undefined,
    keep: (hash: Hex) => write([...read(), hash]),
    drop: (hash: Hex) => write(read().filter((h) => h !== hash)),
  };
}

/** Money sits in three places: the public wallet, the shielded token and the clearinghouse balance. */
const TABS = [
  ['wallet', 'Wallet'],
  ['shielded', 'Shielded'],
  ['trading', 'Trading'],
] as const;
const TAB_OF: Record<string, (typeof TABS)[number][0]> = { deposit: 'shielded', unshield: 'shielded', withdraw: 'trading' };

export default function FundsPage({ focus }: { focus?: string }) {
  // Phones show one balance at a time. Larger screens show all three and ignore this.
  const [tab, setTab] = useState(TAB_OF[focus ?? ''] ?? 'wallet');
  const { address } = useAccount();
  const query = useFunds(address);
  const { get, reveal, busy, error } = useReveal();
  const [shield, setShield] = useState('');
  const [deposit, setDeposit] = useState('');
  const [withdraw, setWithdraw] = useState('');
  const [unshield, setUnshield] = useState('');
  const { data } = query;

  const mintAction = useAction(({ send, account }) => send(usdc, 'mint', [account, 10_000_000_000n]), {
    success: '$10,000 of test USDC added to your wallet.',
  });
  const shieldAction = useAction(
    async ({ send, account }) => {
      const amount = parseUsd(shield)!;
      const allowance = await client.readContract({ ...usdc, functionName: 'allowance', args: [account, token.address] });
      if (allowance < amount) {
        await send(usdc, 'approve', [token.address, amount], 'Step 1 of 2: approve the transfer in your wallet');
      }
      await send(token, 'wrap', [account, amount]);
    },
    { success: 'USDC shielded.', onDone: () => setShield('') },
  );
  const depositAction = useAction(
    async ({ encrypt, send }) => {
      const { handles, proof } = await encrypt(token.address, [{ value: parseUsd(deposit)!, type: 'euint64' }]);
      await send(token, 'confidentialTransferAndCall', [house.address, handles[0], proof, '0x']);
    },
    { success: 'Deposit processed. Decrypt your balances to confirm the amount.', onDone: () => setDeposit('') },
  );
  const withdrawAction = useAction(
    async ({ encrypt, send }) => {
      const { handles, proof } = await encrypt(house.address, [{ value: parseUsd(withdraw)!, type: 'euint64' }]);
      await send(house, 'withdraw', [handles[0], proof]);
    },
    { success: 'Withdrawal processed. Decrypt your balances to confirm the amount.', onDone: () => setWithdraw('') },
  );
  // Unshielding takes two transactions. The first one is kept until the second lands, so it can be finished later.
  const { waiting, keep, drop } = useUnfinishedUnshields(address);
  const unshieldAction = useAction(
    async ({ sdk, step }) => {
      step('Confirm in your wallet, then wait for the decryption proof');
      let first: Hex | undefined;
      const onUnwrapSubmitted = (hash: Hex) => keep((first = hash));
      try {
        await (await sdk()).createWrappedToken(token.address).unshield(parseUsd(unshield)!, { onUnwrapSubmitted });
      } catch (e) {
        // Anyone may send the second transaction. If another account sends it first, the money has still arrived.
        if ((e as { code?: string }).code !== 'UNSHIELD_ALREADY_FINALIZED') throw e;
      }
      if (first) drop(first);
    },
    { success: 'USDC is back in your wallet.', onDone: () => setUnshield('') },
  );
  const resumeAction = useAction(
    async ({ sdk, step }) => {
      step('Waiting for the decryption proof, then confirm in your wallet');
      try {
        await (await sdk()).createWrappedToken(token.address).resumeUnshield(waiting!);
      } catch (e) {
        const { code } = e as { code?: string };
        // The first transaction failed, so no money left the shielded balance.
        if (code === 'CONFIGURATION') drop(waiting!);
        if (code !== 'UNSHIELD_ALREADY_FINALIZED') throw e;
      }
      drop(waiting!);
    },
    { success: 'USDC is back in your wallet.' },
  );

  if (!address)
    return <ConnectPrompt title="Funds">Connect a wallet to add test money and move it into your trading balance.</ConnectPrompt>;
  if (!data)
    return query.isError ? <LoadError what="your balances" retry={() => void query.refetch()} /> : <PageSkeleton blocks={[6, 26]} />;
  const shielded = get(data.shielded) as bigint | undefined;
  const free = get(data.free) as bigint | undefined;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Funds</h1>
          <p className="lede">Shield USDC to encrypt your balance, then deposit it to trade. Withdraw the same way in reverse.</p>
        </div>
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            reveal([
              { handle: data.shielded, contract: token.address },
              { handle: data.free, contract: house.address },
            ])
          }
        >
          <LockOpen aria-hidden="true" />
          {busy ? 'Decrypting…' : 'Decrypt balances'}
        </button>
      </header>
      {error && <FieldError>{error}</FieldError>}
      {data.gas === 0n && !isLocal && (
        <p className="notice">
          This wallet has no tBNB, so it can’t pay for gas. Get some from the BNB testnet faucet before you continue.{' '}
          <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">
            Open the faucet
          </a>
        </p>
      )}
      {waiting && !unshieldAction.busy && (
        <div className="notice">
          <Info aria-hidden="true" />
          <div className="stack">
            <p>An unshield still needs its second transaction. Finish it to get the USDC in your wallet.</p>
            <div>
              <button className="button" disabled={resumeAction.busy} onClick={resumeAction.run}>
                Finish unshielding
              </button>
              <ActionStatus action={resumeAction} />
            </div>
          </div>
        </div>
      )}
      <div className="segmented funds-tabs" role="group" aria-label="Show one balance">
        {TABS.map(([key, label]) => (
          <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-third grid-stretch funds" data-tab={tab}>
        <section className="card step-card" data-panel="wallet" aria-labelledby="wallet-title">
          <div>
            <div className="card-head">
              <h2 id="wallet-title">Wallet</h2>
              <Public />
            </div>
            <p className="figure">{formatBalance(data.wallet)}</p>
            <p className="hint">Test USDC. It has no value.</p>
          </div>
          <div>
            <button className="button button-quiet" autoFocus={focus === 'mint'} onClick={mintAction.run} disabled={mintAction.busy}>
              Get $10,000 test USDC
            </button>
            <ActionStatus action={mintAction} />
          </div>
          <AmountForm
            label="Shield USDC"
            submit="Shield"
            value={shield}
            onChange={setShield}
            action={shieldAction}
            autoFocus={focus === 'shield'}
            max={data.wallet}
            problem={check(shield, data.wallet, 'your wallet')}
            hint="Anyone can see the amount you shield."
          />
        </section>
        <section className="card step-card" data-panel="shielded" aria-labelledby="shielded-title">
          <div>
            <div className="card-head">
              <h2 id="shielded-title">Shielded cUSDC</h2>
              <Private />
            </div>
            <p className="figure">
              <Sealed handle={data.shielded}>{(v: bigint) => formatBalance(v)}</Sealed>
            </p>
            <p className="hint">Held by your wallet, with an encrypted balance.</p>
          </div>
          <AmountForm
            label="Deposit to trading balance"
            submit="Deposit"
            value={deposit}
            onChange={setDeposit}
            action={depositAction}
            autoFocus={focus === 'deposit'}
            max={shielded}
            problem={check(deposit, shielded, 'shielded cUSDC')}
            hint="The amount is encrypted. If you don’t have enough, nothing moves."
          />
          <AmountForm
            label="Unshield to wallet"
            submit="Unshield"
            value={unshield}
            onChange={setUnshield}
            action={unshieldAction}
            autoFocus={focus === 'unshield'}
            max={shielded}
            problem={check(unshield, shielded, 'shielded cUSDC')}
            hint="Makes this amount public. Takes two transactions."
          />
        </section>
        <section className="card step-card" data-panel="trading" aria-labelledby="trading-title">
          <div>
            <div className="card-head">
              <h2 id="trading-title">Trading balance</h2>
              <Private />
            </div>
            <p className="figure">
              <Sealed handle={data.free}>{(v: bigint) => formatBalance(v)}</Sealed>
            </p>
            <p className="hint">Ready to trade. Collateral in open positions is separate.</p>
          </div>
          <AmountForm
            label="Withdraw to shielded cUSDC"
            submit="Withdraw"
            value={withdraw}
            onChange={setWithdraw}
            action={withdrawAction}
            autoFocus={focus === 'withdraw'}
            max={free}
            problem={check(withdraw, free, 'your trading balance')}
            hint="The amount is encrypted. If you don’t have enough, nothing moves."
          />
          <div>
            <a className="button button-quiet" href="#/trade">
              Open a position
            </a>
          </div>
        </section>
      </div>
    </>
  );
}
