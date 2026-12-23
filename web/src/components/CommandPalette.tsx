import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  BookOpen,
  ChartLine,
  Copy,
  Droplets,
  EyeOff,
  Footprints,
  Hash,
  LayoutGrid,
  LogOut,
  RefreshCw,
  ScanEye,
  Shield,
  ShieldOff,
  SunMoon,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Command } from 'cmdk';
import { Dialog } from 'radix-ui';
import { useRef, useState } from 'react';
import { useAccount, useDisconnect } from 'wagmi';

import { RESOURCES, useMarkets, useOperator, usePositions } from '../chain';
import { useReveal } from '../reveal';
import { go } from '../route';
import { shortName, slug } from '../series';
import { toggleTheme } from '../theme';
import { copyAddress, useConnectWallet } from './wallet';

type Entry = [label: string, icon: LucideIcon, run: () => void, keywords?: string[]];

export default function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { address } = useAccount();
  const { disconnect } = useDisconnect();
  const { run: connect } = useConnectWallet();
  const { data: positions } = usePositions(address);
  const { data: markets } = useMarkets();
  const { data: operator } = useOperator();
  const { any, hide } = useReveal();
  const [query, setQuery] = useState('');

  const typed = /^#?(\d+)$/.exec(query.trim())?.[1];
  const lookup = typed && Number(typed) >= 1 && Number(typed) <= (operator?.positions ?? 0) ? typed : undefined;
  const groups: [string, Entry[]][] = [
    [
      'Pages',
      [
        ['Market', ChartLine, () => go(''), ['price', 'benchmark', 'series', 'chart']],
        ['Trade', ArrowLeftRight, () => go('trade'), ['open', 'long', 'short', 'order']],
        ['Portfolio', LayoutGrid, () => go('portfolio'), ['positions', 'pnl', 'decrypt']],
        ['Funds', Wallet, () => go('funds'), ['balance', 'collateral']],
        ['Protocol', BookOpen, () => go('protocol'), ['privacy', 'contracts', 'help', 'limits']],
        ['Start in 3 steps', Footprints, () => go('start'), ['help', 'guide', 'faucet', 'tbnb', 'gas']],
        ['Try to read a trade', ScanEye, () => go('try'), ['privacy', 'decrypt', 'proof']],
        ['Operator', Wrench, () => go('operator'), ['pause', 'pool', 'reporter', 'admin']],
      ],
    ],
    [
      'Actions',
      [
        ['Get test USDC', Droplets, () => go('funds/mint'), ['faucet']],
        ['Shield USDC', Shield, () => go('funds/shield'), ['wrap', 'encrypt']],
        ['Deposit to trading balance', ArrowDownToLine, () => go('funds/deposit')],
        ['Withdraw from trading balance', ArrowUpFromLine, () => go('funds/withdraw')],
        ['Unshield cUSDC', ShieldOff, () => go('funds/unshield'), ['unwrap']],
        ['Move the simulated price', RefreshCw, () => go('market/simulate'), ['advance', 'publish', 'benchmark']],
        ...(any ? [['Hide decrypted values', EyeOff, hide] as Entry] : []),
        ['Switch light or dark theme', SunMoon, toggleTheme],
        ...(address
          ? ([
              ['Copy my address', Copy, () => void copyAddress(address)],
              ['Disconnect wallet', LogOut, () => disconnect()],
            ] as Entry[])
          : [['Connect wallet', Wallet, connect] as Entry]),
      ],
    ],
    // A typed position number must not land on "H200".
    ['Markets', (lookup ? [] : RESOURCES).map((r): Entry => [r, ChartLine, () => go(`market/${slug(r)}`), ['price', 'market']])],
    [
      'Your positions',
      (positions ?? []).map((p): Entry => [
        `${shortName(markets?.find((m) => m.id === p.marketId)?.params.resource ?? 'Position')} #${p.id}`,
        Hash,
        () => go(`position/${p.id}`),
        ['position'],
      ]),
    ],
  ];
  // A chosen entry runs once the dialog has let go of focus, so it can move focus itself.
  // Dismissing the palette returns focus to where it was.
  const chosen = useRef<() => void>(undefined);
  const pick = (run: () => void) => {
    chosen.current = run;
    onOpenChange(false);
    setQuery('');
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog palette"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            if (!chosen.current) return;
            e.preventDefault();
            chosen.current();
            chosen.current = undefined;
          }}
        >
          <Dialog.Title className="sr">Search pages and actions</Dialog.Title>
          <Command label="Search pages and actions">
            <Command.Input value={query} onValueChange={setQuery} placeholder="Search, or type a position number" />
            <Command.List>
              <Command.Empty>Nothing matches. Try “deposit”, “price” or a position number.</Command.Empty>
              {lookup && (
                <Command.Item
                  forceMount
                  className="menu-item"
                  value={`position ${lookup}`}
                  keywords={[query]}
                  onSelect={() => pick(() => go(`position/${lookup}`))}
                >
                  <Hash aria-hidden="true" />
                  Open position #{lookup}
                </Command.Item>
              )}
              {groups.map(
                ([heading, entries]) =>
                  entries.length > 0 && (
                    <Command.Group key={heading} heading={heading}>
                      {entries.map(([label, Icon, run, keywords]) => (
                        <Command.Item key={label} className="menu-item" value={label} keywords={keywords} onSelect={() => pick(run)}>
                          <Icon aria-hidden="true" />
                          {label}
                        </Command.Item>
                      ))}
                    </Command.Group>
                  ),
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
