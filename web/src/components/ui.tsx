import { useState, type ReactNode } from 'react';
import type { Hex } from 'viem';

import type { Action } from '../chain';
import { explorerUrl } from '../config';
import { shortHex } from '../format';
import { useReveal } from '../reveal';

type Clear = bigint | boolean;

/** A confidential value: a redaction bar until its owner decrypts it. */
export function Sealed({ handle, children }: { handle: Hex | undefined; children?: (value: never) => ReactNode }) {
  const { get, busy } = useReveal();
  const value = get(handle) as Clear | undefined;
  if (value === undefined) {
    return (
      <span className={busy ? 'sealed sealed-busy' : 'sealed'} title="Encrypted onchain. Only the owner can decrypt it.">
        <span className="visually-hidden">Encrypted</span>
      </span>
    );
  }
  return <span className="revealed">{children ? (children as (v: Clear) => ReactNode)(value) : String(value)}</span>;
}

export function Address({ value, kind = 'address', full }: { value: string; kind?: 'address' | 'tx'; full?: boolean }) {
  const href = explorerUrl(kind, value);
  const text = full ? value : shortHex(value);
  return href ? (
    <a className="mono" href={href} target="_blank" rel="noreferrer" title={value}>{text}</a>
  ) : (
    <span className="mono" title={value}>{text}</span>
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

/** Progress, transaction link and outcome of an action. */
export function ActionStatus({ action, success }: { action: Action; success?: ReactNode }) {
  if (!action.busy && !action.error && !(action.done && (success || action.hash))) return null;
  return (
    <div className={action.error ? 'status status-error' : 'status'} role="status">
      {action.busy && <span>{action.step ?? 'Preparing'}…</span>}
      {action.error && <span>{action.error}</span>}
      {!action.busy && !action.error && action.done && <span>{success ?? 'Confirmed.'}</span>}
      {action.hash && <span> Transaction <Address value={action.hash} kind="tx" /></span>}
    </div>
  );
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
  success?: ReactNode;
}) {
  const [touched, setTouched] = useState(false);
  const id = props.label.toLowerCase().replaceAll(' ', '-');
  return (
    <form
      className="amount-form"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!props.problem) props.action.run();
      }}
    >
      <label htmlFor={id}>{props.label}</label>
      <div className="amount-row">
        <input
          id={id} inputMode="decimal" autoComplete="off" placeholder="0.00" value={props.value}
          onChange={(e) => { props.action.reset(); setTouched(false); props.onChange(e.target.value); }}
        />
        <button className="button button-secondary" disabled={props.action.busy || props.disabled}>{props.submit}</button>
      </div>
      {touched && props.problem ? <p className="field-error">{props.problem}</p> : props.hint && <p className="hint">{props.hint}</p>}
      <ActionStatus action={props.action} success={props.success} />
    </form>
  );
}
