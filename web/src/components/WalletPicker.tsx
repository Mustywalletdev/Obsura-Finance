import { ChevronRight, Wallet } from 'lucide-react';
import { Dialog } from 'radix-ui';
import type { Connector } from 'wagmi';

const handheld = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Links that open this page in the browser inside a wallet app, where the wallet can connect. */
function apps() {
  const url = location.origin + location.pathname;
  const okx = `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`;
  return [
    ['MetaMask', `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, '')}`],
    ['OKX Wallet', `https://www.okx.com/download?deeplink=${encodeURIComponent(okx)}`],
  ];
}

/** Shown when there is a choice of wallets, or none in this browser. */
export default function WalletPicker(props: { wallets: readonly Connector[]; onPick: (wallet: Connector) => void; onClose: () => void }) {
  const { wallets } = props;
  return (
    <Dialog.Root open onOpenChange={props.onClose}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title asChild>
            <h2>{wallets.length ? 'Choose a wallet' : handheld ? 'Open in your wallet app' : 'Install a wallet'}</h2>
          </Dialog.Title>
          <Dialog.Description className="muted">
            {wallets.length
              ? 'These wallets are installed in this browser.'
              : handheld
                ? 'This browser has no wallet. Open Obsura inside your wallet app, then connect there.'
                : 'This browser has no wallet. Install MetaMask, then reload this page.'}
          </Dialog.Description>
          <div className="wallets">
            {wallets.map((wallet) => (
              <button key={wallet.uid} className="menu-item" onClick={() => props.onPick(wallet)}>
                {wallet.icon ? <img src={wallet.icon} alt="" width="28" height="28" /> : <Wallet aria-hidden="true" />}
                {wallet.name}
                <ChevronRight aria-hidden="true" />
              </button>
            ))}
            {!wallets.length &&
              (handheld ? apps() : [['Get MetaMask', 'https://metamask.io/download/']]).map(([name, href]) => (
                <a key={name} className="menu-item" href={href} {...(!handheld && { target: '_blank', rel: 'noreferrer' })}>
                  <Wallet aria-hidden="true" />
                  {name}
                  <ChevronRight aria-hidden="true" />
                </a>
              ))}
          </div>
          <Dialog.Close className="button button-quiet">Cancel</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
