import { ChevronDown } from 'lucide-react';
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { useAccount, useConnect, useSwitchChain, type Connector } from 'wagmi';

import { chain, isLocal, loadSdk } from '../config';
import { shortHex } from '../format';
import { notify } from '../notify';

const WalletMenu = lazy(() => import('./WalletMenu'));
const WalletPicker = lazy(() => import('./WalletPicker'));

let picking = false;
const listeners = new Set<() => void>();
const setPicking = (open: boolean) => {
  picking = open;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Wallets that announced themselves, or the one older wallets put on the page. */
function useWallets() {
  const { connectors } = useConnect();
  return () => {
    const announced = connectors.filter((connector) => connector.id !== 'injected');
    if (announced.length) return announced;
    return 'ethereum' in window ? connectors.slice(0, 1) : [];
  };
}

export function useConnectWallet() {
  const { connect, isPending } = useConnect();
  const wallets = useWallets();
  const pick = (connector: Connector) => {
    setPicking(false);
    connect(
      { connector, chainId: chain.id },
      { onError: () => notify('error', 'The wallet did not connect. Open your wallet, then try again.') },
    );
  };
  const run = () => {
    const found = wallets();
    if (found.length === 1) pick(found[0]);
    else setPicking(true);
  };
  return { run, pick, wallets, isPending };
}

/** Mounted once. Opens when connecting needs a choice. */
export function WalletDialog() {
  const open = useSyncExternalStore(subscribe, () => picking);
  const { pick, wallets } = useConnectWallet();
  if (!open) return null;
  return (
    <Suspense>
      <WalletPicker wallets={wallets()} onPick={pick} onClose={() => setPicking(false)} />
    </Suspense>
  );
}

export function ConnectButton() {
  const { run, isPending } = useConnectWallet();
  return (
    <button className="button" disabled={isPending} onClick={run}>
      {isPending ? 'Check your wallet…' : 'Connect wallet'}
    </button>
  );
}

export const copyAddress = (address: string) =>
  navigator.clipboard.writeText(address).then(
    () => notify('success', 'Address copied'),
    () => notify('error', 'Your browser blocked copying. Copy the address from your wallet.'),
  );

export function WalletControl() {
  const { address, chainId } = useAccount();
  const { switchChain, isPending } = useSwitchChain();
  useEffect(() => {
    // Anyone with a wallet connected is likely to encrypt or decrypt next.
    if (address) void loadSdk();
  }, [address]);

  if (!address) return <ConnectButton />;
  if (chainId !== chain.id) {
    return (
      <button
        className="button"
        disabled={isPending}
        onClick={() =>
          switchChain({ chainId: chain.id }, { onError: () => notify('error', 'The network did not change. Switch it in your wallet.') })
        }
      >
        Switch to {isLocal ? 'local node' : 'BNB testnet'}
      </button>
    );
  }
  // Holds the menu's place while its code loads, so nothing shifts.
  const placeholder = (
    <button className="button" aria-label={`Wallet ${shortHex(address)}`} aria-busy="true">
      <span className="mono">{shortHex(address)}</span>
      <ChevronDown aria-hidden="true" />
    </button>
  );
  return (
    <Suspense fallback={placeholder}>
      <WalletMenu address={address} />
    </Suspense>
  );
}
