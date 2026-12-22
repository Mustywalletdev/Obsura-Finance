import { useState } from 'react';
import { useAccount } from 'wagmi';

import { client, house, token, usdc, useAction, useFunds } from '../chain';
import { formatUsd, parseUsd } from '../format';
import { useReveal } from '../reveal';
import { ActionStatus, AmountForm, Sealed } from './ui';

const check = (text: string, available: bigint | undefined, where: string) => {
  const amount = parseUsd(text);
  if (amount === undefined || amount === 0n) return 'Enter an amount above zero, with at most 6 decimals.';
  if (available !== undefined && amount > available) return `That is more than the ${formatUsd(available)} in ${where}.`;
};

/** Collateral in three places: public wallet, shielded token, and the clearinghouse account. */
export function Funds() {
  const { address } = useAccount();
  const { data } = useFunds(address);
  const { get, reveal, busy, error } = useReveal();
  const [shield, setShield] = useState('');
  const [deposit, setDeposit] = useState('');
  const [withdraw, setWithdraw] = useState('');
  const [unshield, setUnshield] = useState('');

  const shielded = get(data?.shielded) as bigint | undefined;
  const free = get(data?.free) as bigint | undefined;

  const mintAction = useAction(({ send, account }) => send(usdc, 'mint', [account, 10_000_000_000n]));
  const shieldAction = useAction(async ({ send, account }) => {
    const amount = parseUsd(shield)!;
    const allowance = await client.readContract({ ...usdc, functionName: 'allowance', args: [account, token.address] });
    if (allowance < amount) await send(usdc, 'approve', [token.address, amount]);
    await send(token, 'wrap', [account, amount]);
  }, () => setShield(''));
  const depositAction = useAction(async ({ encrypt, send }) => {
    const { handles, proof } = await encrypt(token.address, [{ value: parseUsd(deposit)!, type: 'euint64' }]);
    await send(token, 'confidentialTransferAndCall', [house.address, handles[0], proof, '0x']);
  }, () => setDeposit(''));
  const withdrawAction = useAction(async ({ encrypt, send }) => {
    const { handles, proof } = await encrypt(house.address, [{ value: parseUsd(withdraw)!, type: 'euint64' }]);
    await send(house, 'withdraw', [handles[0], proof]);
  }, () => setWithdraw(''));
  const unshieldAction = useAction(async ({ sdk, step }) => {
    step('Confirm in your wallet, then wait for the decryption proof');
    await sdk.createWrappedToken(token.address).unshield(parseUsd(unshield)!);
  }, () => setUnshield(''));

  if (!address || !data) return null;
  return (
    <section className="funds">
      <div className="section-head">
        <h2>Collateral</h2>
        <button
          className="link" disabled={busy}
          onClick={() => reveal([{ handle: data.shielded, contract: token.address }, { handle: data.free, contract: house.address }])}
        >
          Decrypt my balances
        </button>
      </div>
      {error && <p className="field-error">{error}</p>}
      <div className="funds-grid">
        <div>
          <h3>Wallet <span className="tag">Public</span></h3>
          <p className="figure">{formatUsd(data.wallet)}</p>
          <p className="hint">Mock USDC. It has no value.</p>
          <button className="button button-secondary" onClick={mintAction.run} disabled={mintAction.busy}>Get $10,000 test USDC</button>
          <ActionStatus action={mintAction} success="Added to your wallet." />
          <AmountForm
            label="Shield" submit="Shield" value={shield} onChange={setShield} action={shieldAction}
            problem={check(shield, data.wallet, 'your wallet')} hint="The amount you shield is public."
            success="Shielded as cUSDC."
          />
        </div>
        <div>
          <h3>Shielded <span className="tag tag-sealed">Confidential</span></h3>
          <p className="figure"><Sealed handle={data.shielded}>{(v: bigint) => formatUsd(v)}</Sealed></p>
          <p className="hint">cUSDC held by your wallet.</p>
          <AmountForm
            label="Deposit to Obsura" submit="Deposit" value={deposit} onChange={setDeposit} action={depositAction}
            problem={check(deposit, shielded, 'shielded cUSDC')} hint="Encrypted. A deposit above your shielded balance moves nothing."
            success="Deposit processed. Decrypt your balances to confirm the amount."
          />
          <AmountForm
            label="Unshield to wallet" submit="Unshield" value={unshield} onChange={setUnshield} action={unshieldAction}
            problem={check(unshield, shielded, 'shielded cUSDC')} hint="Makes this amount public. Takes two transactions."
            success="Back in your public wallet balance."
          />
        </div>
        <div>
          <h3>Trading account <span className="tag tag-sealed">Confidential</span></h3>
          <p className="figure"><Sealed handle={data.free}>{(v: bigint) => formatUsd(v)}</Sealed></p>
          <p className="hint">Free balance. Position collateral is held separately.</p>
          <AmountForm
            label="Withdraw to shielded" submit="Withdraw" value={withdraw} onChange={setWithdraw} action={withdrawAction}
            problem={check(withdraw, free, 'your free balance')} hint="Encrypted. A request above your free balance pays nothing."
            success="Withdrawal processed. Decrypt your balances to confirm the amount."
          />
        </div>
      </div>
    </section>
  );
}
