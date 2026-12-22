import { ChevronDown, Copy, ExternalLink, LogOut, Wrench } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';

import { sameAddress, useOperator } from '../chain';
import { chain, explorerUrl, isLocal, loadSdk } from '../config';
import { shortHex } from '../format';

export function useConnectWallet() {
  const { connect, connectors, isPending } = useConnect();
  const run = () =>
    connect(
      { connector: connectors[0], chainId: chain.id },
      {
        onError: (error) =>
          toast.error(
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
    () => toast.success('Address copied'),
    () => toast.error('Your browser blocked copying. Copy the address from your wallet.'),
  );

export function WalletControl() {
  const { address, chainId } = useAccount();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending } = useSwitchChain();
  const { data: operator } = useOperator();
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
          switchChain({ chainId: chain.id }, { onError: () => toast.error('The network did not change. Switch it in your wallet.') })
        }
      >
        Switch to {isLocal ? 'local node' : 'BNB testnet'}
      </button>
    );
  }
  const url = explorerUrl('address', address);
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="button" aria-label={`Wallet ${shortHex(address)}`}>
        <span className="mono">{shortHex(address)}</span>
        <ChevronDown aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align="end" sideOffset={8}>
          <DropdownMenu.Item className="menu-item" onSelect={() => void copyAddress(address)}>
            <Copy aria-hidden="true" />
            Copy address
          </DropdownMenu.Item>
          {url && (
            <DropdownMenu.Item className="menu-item" asChild>
              <a href={url} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" />
                View on BscScan
              </a>
            </DropdownMenu.Item>
          )}
          {operator && (sameAddress(operator.owner, address) || sameAddress(operator.oracleOwner, address)) && (
            <DropdownMenu.Item className="menu-item" asChild>
              <a href="#/operator">
                <Wrench aria-hidden="true" />
                Operator tools
              </a>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item className="menu-item" onSelect={() => disconnect()}>
            <LogOut aria-hidden="true" />
            Disconnect
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
