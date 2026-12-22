import { useZamaSDK } from '@zama-fhe/react-sdk';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { useAccount } from 'wagmi';

import { explainError } from './chain';

type Clear = bigint | boolean;
type Item = { handle: Hex; contract: Address };
type Reveal = {
  /** Decrypted value of a handle, if this session has revealed it. */
  get: (handle: Hex | undefined) => Clear | undefined;
  /** Asks the connected wallet to authorise decryption, then fetches the values. */
  reveal: (items: Item[]) => Promise<void>;
  hide: () => void;
  busy: boolean;
  any: boolean;
  error?: string;
};

const Context = createContext<Reveal | null>(null);

/** Holds decrypted values in component state only. They are cleared on hide, disconnect and account change. */
export function RevealProvider({ children }: { children: ReactNode }) {
  const sdk = useZamaSDK();
  const { address } = useAccount();
  const [values, setValues] = useState<Record<Hex, Clear>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Bumped whenever values are cleared, so a decryption still in flight cannot repopulate them.
  const epoch = useRef(0);

  const hide = useCallback(() => {
    epoch.current += 1;
    setValues({});
  }, []);
  useEffect(() => {
    epoch.current += 1;
    setValues({});
    setError(undefined);
  }, [address]);

  const reveal = useCallback(
    async (items: Item[]) => {
      const pending = items.filter(({ handle }) => handle !== zeroHash && values[handle] === undefined);
      if (pending.length === 0) return;
      const started = epoch.current;
      setBusy(true);
      setError(undefined);
      try {
        const unique = [...new Map(pending.map((i) => [i.handle, i])).values()];
        const clear = (await sdk.decryption.decryptValues(
          unique.map(({ handle, contract }) => ({ encryptedValue: handle, contractAddress: contract })),
        )) as Record<Hex, bigint | number | boolean>;
        if (started !== epoch.current) return;
        setValues((old) => {
          const next = { ...old };
          for (const { handle } of unique) {
            const value = clear[handle];
            if (value !== undefined) next[handle] = typeof value === 'number' ? BigInt(value) : value;
          }
          return next;
        });
      } catch (e) {
        if (started === epoch.current) setError(explainError(e));
      } finally {
        setBusy(false);
      }
    },
    [sdk, values],
  );

  const value = useMemo<Reveal>(
    () => ({
      get: (handle) => (handle === zeroHash ? 0n : handle && values[handle]),
      reveal, hide, busy, error, any: Object.keys(values).length > 0,
    }),
    [values, reveal, hide, busy, error],
  );
  return <Context value={value}>{children}</Context>;
}

export function useReveal() {
  const context = useContext(Context);
  if (!context) throw new Error('RevealProvider is missing');
  return context;
}
