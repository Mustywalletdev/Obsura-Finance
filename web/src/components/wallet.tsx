import { ChevronDown } from 'lucide-react';
import { lazy, Suspense, useEffect } from 'react';
import { useAccount, useConnect, useSwitchChain } from 'wagmi';

import { chain, isLocal, loadSdk } from '../config';
import { shortHex } from '../format';
import { notify } from '../notify';

const WalletMenu = lazy(() => import('./WalletMenu'));

export function useConnectWallet() {
  const { connect, connectors, isPending } = useConnect();
  const run = () =>
    connect(
      { connector: connectors[0], chainId: chain.id },
      {
        onError: (error) =>
          notify(
            'error',
            /provider/i.test(error.message)
              ? 'No wallet found. Install MetaMask or another browser wallet, then try again.'
              : 'The wallet did not connect. Open your wallet, then try again.',
          ),
      },
    );
  return { run, isPending };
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
