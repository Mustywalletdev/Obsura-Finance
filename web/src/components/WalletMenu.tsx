import { ChevronDown, Copy, ExternalLink, LogOut, Wrench } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import type { Address } from 'viem';
import { useDisconnect } from 'wagmi';

import { sameAddress, useOperator } from '../chain';
import { explorerUrl } from '../config';
import { shortHex } from '../format';
import { copyAddress } from './wallet';

export default function WalletMenu({ address }: { address: Address }) {
  const { disconnect } = useDisconnect();
  const { data: operator } = useOperator();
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
