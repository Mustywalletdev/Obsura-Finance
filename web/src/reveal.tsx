import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { useAccount } from 'wagmi';

import { ensureChain, explainError } from './chain';
import { loadSdk } from './config';
import { useRoute } from './route';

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

type Values = Record<Hex, Clear>;
const EMPTY: { owner?: string; values: Values; error?: string } = { values: {} };

const Context = createContext<Reveal | null>(null);

/** Holds decrypted values in component state only. They are cleared on hide, disconnect and account change. */
export function RevealProvider({ children }: { children: ReactNode }) {
  const { address, chainId } = useAccount();
  const [page, argument] = useRoute();
  // Tagged with the wallet that decrypted them, so another wallet never sees them, not even for one frame.
  const [store, setStore] = useState<{ owner?: string; values: Values; error?: string }>(EMPTY);
  const [busy, setBusy] = useState(false);
  const { values, error } = store.owner === address ? store : EMPTY;
  // Bumped whenever values are cleared, so a decryption still in flight cannot bring them back.
  const epoch = useRef(0);

  const hide = useCallback(() => {
    epoch.current += 1;
    setStore(EMPTY);
  }, []);
  useEffect(() => {
    return () => {
      epoch.current += 1;
      setStore(EMPTY);
    };
  }, [address]);

  // A refusal belongs to the page it happened on.
  useEffect(() => () => setStore((s) => (s.error ? { ...s, error: undefined } : s)), [page, argument]);

  const reveal = useCallback(
    async (items: Item[]) => {
      const pending = items.filter(({ handle }) => handle !== zeroHash && values[handle] === undefined);
      if (pending.length === 0) return;
      const started = epoch.current;
      setBusy(true);
      setStore({ owner: address, values });
      try {
        await ensureChain(chainId);
        const sdk = await loadSdk();
        const unique = [...new Map(pending.map((i) => [i.handle, i])).values()];
        const clear = (await sdk.decryption.decryptValues(
          unique.map(({ handle, contract }) => ({ encryptedValue: handle, contractAddress: contract })),
        )) as Record<Hex, bigint | number | boolean>;
        if (started !== epoch.current) return;
        const next = { ...values };
        for (const { handle } of unique) {
          const value = clear[handle];
          if (value !== undefined) next[handle] = typeof value === 'number' ? BigInt(value) : value;
        }
        setStore({ owner: address, values: next });
      } catch (e) {
        if (started === epoch.current) setStore({ owner: address, values, error: explainError(e) });
      } finally {
        setBusy(false);
      }
    },
    [address, chainId, values],
  );

  const value = useMemo<Reveal>(
    () => ({
      get: (handle) => (handle === zeroHash ? 0n : handle && values[handle]),
      reveal,
      hide,
      busy,
      error,
      any: Object.keys(values).length > 0,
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
