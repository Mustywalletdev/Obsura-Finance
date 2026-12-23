import { CircleAlert, LoaderCircle, LockKeyhole, Wallet } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { Hex } from 'viem';

import type { Action } from '../chain';
import { explorerUrl } from '../config';
import { formatBalance, shortHex } from '../format';
import { useReveal } from '../reveal';
import { ConnectButton } from './wallet';

type Clear = bigint | boolean;

/** A confidential value: a halftone screen until its owner decrypts it. */
export function Sealed({ handle, children }: { handle: Hex | undefined; children?: (value: never) => ReactNode }) {
  const { get, busy } = useReveal();
  const value = get(handle) as Clear | undefined;
  if (value === undefined) {
    return (
      <span title="Encrypted onchain. Only its owner can decrypt it.">
        <span className={busy ? 'sealed sealed-busy' : 'sealed'} aria-hidden="true" />
        <span className="sr">Encrypted</span>
      </span>
    );
  }
  return <span className="revealed">{children ? (children as (v: Clear) => ReactNode)(value) : String(value)}</span>;
}

export const Private = () => (
  <span className="tag tag-sealed">
    <LockKeyhole aria-hidden="true" />
    Private
  </span>
);
export const Public = () => <span className="tag">Public</span>;

export function Address({ value, kind = 'address', full }: { value: string; kind?: 'address' | 'tx'; full?: boolean }) {
  const href = explorerUrl(kind, value);
  const text = full ? value : shortHex(value);
  return href ? (
    <a className="mono" translate="no" href={href} target="_blank" rel="noreferrer" title={value}>
      {text}
      <span className="sr"> (opens BscScan)</span>
    </a>
  ) : (
    <span className="mono" translate="no" title={value}>
      {text}
    </span>
  );
}

export function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="rows">
      {rows.map(([label, value], i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const FieldError = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p className="error" id={id} role="alert">
    <CircleAlert aria-hidden="true" />
    <span>{children}</span>
  </p>
);

/** Progress and errors of an action, beside the control that started it. */
export function ActionStatus({ action }: { action: Action }) {
  if (action.busy) {
    return (
      <div className="progress" role="status">
        <LoaderCircle className="spin" aria-hidden="true" />
        <span>
          {action.step ?? 'Preparing'}…
          {action.hash && (
            <>
              {' '}
              Transaction <Address value={action.hash} kind="tx" />
            </>
          )}
        </span>
      </div>
    );
  }
  return action.error ? <FieldError>{action.error}</FieldError> : null;
}

export function AmountForm(props: {
  label: string;
  submit: string;
  action: Action;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  problem?: string;
  hint?: ReactNode;
  /** The known balance, offered as a shortcut. */
  max?: bigint;
  autoFocus?: boolean;
}) {
  const [touched, setTouched] = useState(false);
  const id = useId();
  const invalid = touched && Boolean(props.problem);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(Boolean(props.problem));
        if (!props.problem) props.action.run();
      }}
    >
      <label htmlFor={id}>{props.label}</label>
      <div className="amount-row">
        <div className="affix affix-max">
          <input
            id={id}
            name={id}
            inputMode="decimal"
            enterKeyHint="go"
            autoComplete="off"
            placeholder="0.00"
            value={props.value}
            autoFocus={props.autoFocus}
            aria-invalid={invalid}
            aria-describedby={`${id}-note`}
            onChange={(e) => {
              props.action.reset();
              setTouched(false);
              props.onChange(e.target.value);
            }}
          />
          {props.max ? (
            <button
              type="button"
              aria-label={`Max, ${formatBalance(props.max)}`}
              onClick={() => {
                props.action.reset();
                setTouched(false);
                props.onChange((Number(props.max! / 10_000n) / 100).toFixed(2));
              }}
            >
              Max
            </button>
          ) : null}
        </div>
        <button className="button" disabled={props.action.busy || props.disabled}>
          {props.submit}
        </button>
      </div>
      {invalid ? (
        <FieldError id={`${id}-note`}>{props.problem}</FieldError>
      ) : (
        <p className="hint" id={`${id}-note`}>
          {props.hint}
        </p>
      )}
      <ActionStatus action={props.action} />
    </form>
  );
}

/** Placeholder that holds a page's shape while the chain is read. */
export function PageSkeleton({ blocks = [16, 22] }: { blocks?: number[] }) {
  return (
    <div className="stack" role="status">
      <span className="sr">Loading from the chain</span>
      {blocks.map((height, i) => (
        <span key={i} className="skeleton" style={{ height: `${height}rem` }} />
      ))}
    </div>
  );
}

export function LoadError({ what, retry }: { what: string; retry: () => void }) {
  return (
    <section className="card empty" role="alert">
      <CircleAlert aria-hidden="true" />
      <h1>Couldn’t load {what}</h1>
      <p>The network did not respond. Check your connection, then try again. Your funds and positions are not affected.</p>
      <button className="button" onClick={retry}>
        Try again
      </button>
    </section>
  );
}

export function ConnectPrompt({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card empty">
      <Wallet aria-hidden="true" />
      <h1>{title}</h1>
      <p>{children}</p>
      <ConnectButton />
    </section>
  );
}
