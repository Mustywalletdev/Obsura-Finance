import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { zeroHash } from 'viem';
import { useAccount } from 'wagmi';

import { useFunds, usePositions } from '../chain';
import { ConnectButton } from '../components/wallet';

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
    <span className="sr"> (opens a new tab)</span>
  </a>
);

export default function StartPage() {
  const { address } = useAccount();
  const { data: funds } = useFunds(address);
  const { data: positions } = usePositions(address);
  const done = [Boolean(funds && funds.gas > 0n), Boolean(funds && funds.free !== zeroHash), Boolean(positions?.length)];
  const next = done.indexOf(false);
  const action = (step: number) => (next === step ? 'button' : 'button button-quiet');

  const steps: [title: string, body: ReactNode, action: ReactNode][] = [
    [
      'Get test BNB',
      <p>
        It pays for gas and has no value. Use <Out href="https://www.bnbchain.org/en/testnet-faucet">BNB Chain’s faucet</Out>, which may ask
        your wallet to hold a little real BNB. If it turns you down, try{' '}
        <Out href="https://faucet.quicknode.com/binance-smart-chain/bnb-testnet">QuickNode</Out> or{' '}
        <Out href="https://chainstack.com/bnb-faucet/">Chainstack</Out>.
      </p>,
      address ? null : <ConnectButton />,
    ],
    [
      'Add test funds',
      <p>
        On the Funds page, get $10,000 of test USDC. Shield it to encrypt your balance, then deposit it to trade with. Amounts are public
        when you shield and hidden after that.
      </p>,
      <a className={action(1)} href="#/funds/mint">
        Add funds
      </a>,
    ],
    [
      'Open a private position',
      <p>Choose a market, long or short, a size and your collateral. Your browser encrypts all three before anything is sent.</p>,
      <a className={action(2)} href="#/trade">
        Open a position
      </a>,
    ],
  ];
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Start in 3 steps</h1>
          <p className="lede">Everything here runs on BNB testnet with test tokens. Use a wallet that holds no real money.</p>
        </div>
      </header>
      <ol className="grid grid-third grid-stretch">
        {steps.map(([title, body, button], i) => (
          <li key={title} className="card step-card start-step">
            <span className="start-number" aria-hidden="true">
              {done[i] ? <Check /> : i + 1}
            </span>
            <h2>
              {title}
              {done[i] && <span className="sr"> (done)</span>}
            </h2>
            {body}
            {button && <div>{button}</div>}
          </li>
        ))}
      </ol>
      <section className="card prose" aria-labelledby="after-title">
        <h2 id="after-title">What to do next</h2>
        <p>
          Decrypt your position in <a href="#/portfolio">Portfolio</a>, then <a href="#/try">try to read someone else’s</a>.
        </p>
        <p>
          You can close your position whenever you like. To see one settle instead, use the 1-hour H100 demo series. If the last one has
          expired, open the next one on the <a href="#/">Market page</a>.
        </p>
      </section>
    </>
  );
}
