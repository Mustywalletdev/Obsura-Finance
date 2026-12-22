import { useEffect, useState } from 'react';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';

import { chain, deployment, isLocal } from './config';
import { shortHex } from './format';
import { MarketPage } from './pages/Market';
import { PortfolioPage } from './pages/Portfolio';
import { PositionPage } from './pages/Position';
import { ProtocolPage } from './pages/Protocol';
import { TradePage } from './pages/Trade';

const NAV = [['', 'Market'], ['trade', 'Trade'], ['portfolio', 'Portfolio'], ['protocol', 'Protocol']] as const;

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onChange = () => { setRoute(read()); window.scrollTo(0, 0); };
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function Wallet() {
  const { address, chainId } = useAccount();
  const { connect, connectors, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  if (!address) {
    return (
      <div className="wallet">
        {error && <span className="wallet-error">{/provider/i.test(error.message) ? 'No wallet found' : 'Not connected'}</span>}
        <button className="button" disabled={isPending} onClick={() => connect({ connector: connectors[0], chainId: chain.id })}>Connect wallet</button>
      </div>
    );
  }
  return (
    <div className="wallet">
      {chainId !== chain.id && <button className="button" onClick={() => switchChain({ chainId: chain.id })}>Switch to {isLocal ? 'local node' : 'BNB testnet'}</button>}
      <span className="mono">{shortHex(address)}</span>
      <button className="link" onClick={() => disconnect()}>Disconnect</button>
    </div>
  );
}

export function App() {
  const [page, argument] = useRoute();
  const needsContracts = page !== 'protocol';
  return (
    <>
      <div className="topbar">
        <a className="wordmark" href="#/">Obsura</a>
        <nav aria-label="Main">
          {NAV.map(([path, label]) => (
            <a key={path} href={`#/${path}`} aria-current={page === path || (path === 'portfolio' && page === 'position') ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
        <Wallet />
      </div>
      <p className="testnet-bar">{isLocal ? 'Local development node. Encryption is mocked here.' : 'BNB Smart Chain testnet. Simulated prices, mock collateral, unaudited contracts.'}</p>
      <main>
        {needsContracts && !deployment ? (
          <header className="page-head"><h1>Not deployed yet</h1>
            <p className="lede">No Obsura contracts are recorded for BNB testnet in this build. <a href="#/protocol">Read how the protocol works.</a></p></header>
        ) : page === 'trade' ? <TradePage marketId={argument} />
        : page === 'portfolio' ? <PortfolioPage />
        : page === 'position' && /^\d+$/.test(argument ?? '') ? <PositionPage key={argument} id={BigInt(argument)} />
        : page === 'protocol' ? <ProtocolPage />
        : <MarketPage />}
      </main>
    </>
  );
}
