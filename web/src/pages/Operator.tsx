import { Info } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { isAddress } from 'viem';
import { useAccount } from 'wagmi';

import { client, house, oracleOf, RESOURCES, sameAddress, token, useAction, useFunds, useMarkets, useOperator } from '../chain';
import { ActionStatus, Address, AmountForm, FieldError, LoadError, PageSkeleton, Rows } from '../components/ui';
import { formatBalance, parseUsd } from '../format';
import { useReveal } from '../reveal';

const DURATIONS: [string, bigint][] = [
  ['1 hour', 3_600n],
  ['1 day', 86_400n],
  ['7 days', 604_800n],
  ['30 days', 2_592_000n],
  ['90 days', 7_776_000n],
];

function WithdrawPool({ unsettled, disabled }: { unsettled: number; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const withdraw = useAction(({ send }) => send(house, 'withdrawPool'), { success: 'Pool withdrawn to your shielded cUSDC.' });
  return (
    <div>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger className="button button-quiet" disabled={disabled || unsettled > 0 || withdraw.busy}>
          Withdraw the whole pool
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title asChild>
              <h2>Withdraw the whole pool?</h2>
            </Dialog.Title>
            <Dialog.Description className="muted">
              All pool funds move to your shielded cUSDC. New orders will not be accepted until you fund the pool again. You will also learn
              the combined result of all traders.
            </Dialog.Description>
            <div className="row">
              <button
                className="button button-danger"
                onClick={() => {
                  setOpen(false);
                  withdraw.run();
                }}
              >
                Withdraw pool
              </button>
              <Dialog.Close className="button button-quiet">Keep pool</Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <p className="hint">
        {unsettled > 0
          ? `Settle the ${unsettled} open ${unsettled === 1 ? 'position' : 'positions'} first.`
          : 'No positions are open, so the pool can be withdrawn.'}
      </p>
      <ActionStatus action={withdraw} />
    </div>
  );
}

function ResourceSelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor={id}>Market</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {RESOURCES.map((resource) => (
          <option key={resource}>{resource}</option>
        ))}
      </select>
    </div>
  );
}

/** Everything only the operator can do. Others can read the state but not change it. */
export default function OperatorPage() {
  const { address } = useAccount();
  const query = useOperator();
  const { data: markets } = useMarkets();
  const { data: funds } = useFunds(address);
  const { get } = useReveal();
  const [amount, setAmount] = useState('');
  const [duration, setDuration] = useState('2592000');
  const [resource, setResource] = useState(RESOURCES[0]);
  const [priced, setPriced] = useState(RESOURCES[0]);
  const [reporter, setReporter] = useState('');
  const [touched, setTouched] = useState(false);
  const { data } = query;

  const pause = useAction(({ send }) => send(house, 'setOpeningPaused', [!data!.paused]), {
    success: data?.paused ? 'New positions are open again.' : 'New positions are paused.',
  });
  const fund = useAction(
    async ({ encrypt, send }) => {
      const { handles, proof } = await encrypt(token.address, [{ value: parseUsd(amount)!, type: 'euint64' }]);
      const data = await client.readContract({ ...house, functionName: 'fundPoolData' });
      await send(token, 'confidentialTransferAndCall', [house.address, handles[0], proof, data]);
    },
    { success: 'Pool funding processed.', onDone: () => setAmount('') },
  );
  const template = markets?.find((m) => m.params.resource === resource);
  const openSeries = useAction(({ send }) => send(house, 'openMarket', [{ ...template!.params, duration: BigInt(duration) }]), {
    success: 'New series opened.',
  });
  const allow = useAction(({ send }) => send(oracleOf(priced), 'setReporter', [reporter, true]), {
    success: 'This wallet can now publish prices.',
    onDone: () => setReporter(''),
  });
  const revoke = useAction(({ send }) => send(oracleOf(priced), 'setReporter', [reporter, false]), {
    success: 'This wallet can no longer publish prices.',
    onDone: () => setReporter(''),
  });

  if (!data)
    return query.isError ? <LoadError what="the operator tools" retry={() => void query.refetch()} /> : <PageSkeleton blocks={[6, 24]} />;
  const owner = sameAddress(address, data.owner);
  const oracleOwner = sameAddress(address, data.oracleOwner);
  const shielded = get(funds?.shielded) as bigint | undefined;
  const parsed = parseUsd(amount);
  const reporterProblem = isAddress(reporter) ? undefined : 'Enter a full wallet address, starting with 0x.';
  const changeReporter = (run: () => void) => () => {
    setTouched(true);
    if (!reporterProblem) run();
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Operator tools</h1>
          <p className="lede">Pause trading, manage the clearing pool, open series and choose who publishes prices.</p>
        </div>
      </header>
      {!owner && !oracleOwner && (
        <div className="notice">
          <Info aria-hidden="true" />
          <p>
            These controls work only for the operator wallet, <Address value={data.owner} />.{' '}
            {address ? 'Switch to it in your wallet to use them.' : 'Connect it to use them.'}
          </p>
        </div>
      )}
      <div className="grid grid-half grid-stretch">
        <section className="card stack" aria-labelledby="trading-title">
          <h2 id="trading-title">Trading</h2>
          <Rows
            rows={[
              ['New positions', data.paused ? 'Paused' : 'Open'],
              ['Positions opened', data.positions],
              ['Not settled yet', data.unsettled],
            ]}
          />
          <div>
            <button className="button button-quiet" disabled={!owner || pause.busy} onClick={pause.run}>
              {data.paused ? 'Resume new positions' : 'Pause new positions'}
            </button>
            <p className="hint">Pausing never blocks margin checks, settlement or withdrawals.</p>
            <ActionStatus action={pause} />
          </div>
        </section>
        <section className="card stack" aria-labelledby="pool-title">
          <h2 id="pool-title">Clearing pool</h2>
          <AmountForm
            label="Add to the pool"
            submit="Fund"
            value={amount}
            onChange={setAmount}
            action={fund}
            disabled={!owner}
            problem={
              !parsed
                ? 'Enter an amount above zero, such as 5000.00.'
                : shielded !== undefined && parsed > shielded
                  ? `You have ${formatBalance(shielded)} in shielded cUSDC. Enter that or less.`
                  : undefined
            }
            hint="Comes from your shielded cUSDC. The amount is encrypted."
          />
          <WithdrawPool unsettled={data.unsettled} disabled={!owner} />
        </section>
        <section className="card stack" aria-labelledby="open-title">
          <h2 id="open-title">Open a series</h2>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              openSeries.run();
            }}
          >
            <ResourceSelect id="open-resource" value={resource} onChange={setResource} />
            <div>
              <label htmlFor="duration">Runs for</label>
              <div className="amount-row">
                <select id="duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
                  {DURATIONS.map(([label, seconds]) => (
                    <option key={label} value={seconds.toString()}>
                      {label}
                    </option>
                  ))}
                </select>
                <button className="button" disabled={!owner || !template || openSeries.busy}>
                  Open series
                </button>
              </div>
              <p className="hint">Uses the same margin, fees and price source as this market’s first series.</p>
              <ActionStatus action={openSeries} />
            </div>
          </form>
        </section>
        <section className="card stack" aria-labelledby="reporter-title">
          <h2 id="reporter-title">Price reporters</h2>
          <ResourceSelect id="reporter-resource" value={priced} onChange={setPriced} />
          <div>
            <label htmlFor="reporter">Wallet address</label>
            <input
              id="reporter"
              className="mono"
              autoComplete="off"
              spellCheck={false}
              placeholder="0x"
              value={reporter}
              aria-invalid={touched && Boolean(reporterProblem)}
              aria-describedby="reporter-note"
              onChange={(e) => {
                setTouched(false);
                setReporter(e.target.value.trim());
              }}
            />
            {touched && reporterProblem ? (
              <FieldError id="reporter-note">{reporterProblem}</FieldError>
            ) : (
              <p className="hint" id="reporter-note">
                A reporter can publish a chosen price, within 25% of the last one.
              </p>
            )}
          </div>
          <div>
            <div className="row">
              <button className="button button-quiet" disabled={!oracleOwner || allow.busy} onClick={changeReporter(allow.run)}>
                Allow
              </button>
              <button className="button button-quiet" disabled={!oracleOwner || revoke.busy} onClick={changeReporter(revoke.run)}>
                Remove
              </button>
            </div>
            <ActionStatus action={allow} />
            <ActionStatus action={revoke} />
          </div>
        </section>
      </div>
    </>
  );
}
