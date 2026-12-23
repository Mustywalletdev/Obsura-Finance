import type { ReactNode } from 'react';

import { Address, Private, Public, Rows } from '../components/ui';
import { chain, deployment, isLocal, zamaContracts } from '../config';
import { shortName } from '../series';

const PRIVATE = [
  'Direction, quantity and value of a position',
  'Collateral and trading balance',
  'PnL, equity and maintenance margin',
  'Whether an order was accepted',
  'Whether a position was liquidated',
  'What a position paid out',
];
const PUBLIC = [
  'Your wallet address',
  'When you opened or closed a trade, and which series',
  'The prices a position opened and closed at',
  'Amounts you shield or unshield',
  'Prices, contract terms and code',
];

export default function ProtocolPage() {
  const list = (items: string[]) => (
    <ul className="plain-rows">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
  return (
    <>
      <header className="page-head">
        <div>
          <h1>How Obsura works</h1>
          <p className="lede">
            Obsura checks margin, works out PnL and settles positions while the numbers stay encrypted, using Zama’s FHEVM.
          </p>
        </div>
        <a className="button" href="#/try">
          Try to read a trade
        </a>
      </header>
      <div className="grid grid-half grid-stretch">
        <section className="card" aria-labelledby="private-title">
          <div className="card-head">
            <h2 id="private-title">Only you can see</h2>
            <Private />
          </div>
          {list(PRIVATE)}
        </section>
        <section className="card" aria-labelledby="public-title">
          <div className="card-head">
            <h2 id="public-title">Anyone can see</h2>
            <Public />
          </div>
          {list(PUBLIC)}
        </section>
      </div>
      <div className="grid grid-half">
        <section className="card" aria-labelledby="flow-title">
          <div className="card-head">
            <h2 id="flow-title">From order to settlement</h2>
          </div>
          <ol className="steps-prose">
            <li>
              <p>
                Your browser encrypts the direction, size and collateral. The contract checks margin and balance without decrypting them.
              </p>
            </li>
            <li>
              <p>
                The clearing pool sets aside the most your position could win within the price limits. Your loss can never exceed your
                collateral and fee.
              </p>
            </li>
            <li>
              <p>
                Anyone can run a margin check. It looks the same onchain whether or not the position closes, and only its owner can decrypt
                the outcome.
              </p>
            </li>
            <li>
              <p>
                You can close early at the current price. Otherwise, the first price published after expiry becomes the settlement price,
                and anyone can settle the position into its owner’s trading balance.
              </p>
            </li>
          </ol>
        </section>
        <section className="card prose" aria-labelledby="limits-title">
          <h2 id="limits-title">Know the limits</h2>
          <p>Obsura hides amounts, but it does not make you anonymous. Your address and activity are visible.</p>
          <p>Prices are simulated, funds are test tokens and the contracts have not been audited.</p>
          <p>
            Once every position has settled, the operator can withdraw the pool and learn the combined result of all traders. If there was
            only one trader, that is their result.
          </p>
          <p>Your privacy also depends on Zama’s testnet, which computes on the encrypted values and holds the decryption keys.</p>
        </section>
      </div>
      <section className="card" aria-labelledby="mainnet-title">
        <div className="card-head">
          <h2 id="mainnet-title">What mainnet needs</h2>
          <span className="tag">Not started</span>
        </div>
        <Rows
          rows={[
            [
              'Real prices',
              'Licensed indices for each market, such as Ornn’s or Silicon Data’s for GPUs, published by several signers. No agreement yet',
            ],
            ['Security', 'An outside audit of the contracts, with fixes checked by the auditor'],
            ['Pool money', 'Outside funding for the clearing pool, and limits sized to it'],
            ['Operator control', 'A shared wallet with a public delay in place of today’s single key'],
          ]}
        />
      </section>
      <section className="card" aria-labelledby="contracts-title">
        <div className="card-head">
          <h2 id="contracts-title">Contracts</h2>
          {deployment && (
            <a className="link" href="#/operator">
              Operator tools
            </a>
          )}
        </div>
        <Rows
          rows={[
            ['Network', `${isLocal ? 'Local test network' : 'BNB Smart Chain testnet'}, chain ID ${chain.id}`],
            ...(deployment
              ? ([
                  ['Obsura clearinghouse', <Address value={deployment.clearinghouse} />],
                  ...(isLocal
                    ? []
                    : [
                        [
                          'Verified source code',
                          <a href={`https://sourcify.dev/server/repo-ui/97/${deployment.clearinghouse}`} target="_blank" rel="noreferrer">
                            Sourcify
                          </a>,
                        ],
                      ]),
                  ...Object.entries(deployment.oracles).map(([resource, value]) => [
                    `Simulated price, ${shortName(resource)}`,
                    <Address value={value} />,
                  ]),
                  ['cUSDC (test token)', <Address value={deployment.collateralToken} />],
                  ['USDC (test token)', <Address value={deployment.underlyingToken} />],
                ] as [string, ReactNode][])
              : [['Obsura clearinghouse', 'Not deployed yet'] as [string, ReactNode]]),
            ...(isLocal ? [] : zamaContracts.map(([name, value]) => [`Zama ${name}`, <Address value={value} />] as [string, ReactNode])),
          ]}
        />
      </section>
    </>
  );
}
