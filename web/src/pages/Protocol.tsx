import { Address, Rows } from '../components/ui';
import { chain, deployment, isLocal, zamaContracts } from '../config';

const VISIBILITY: [string, string][] = [
  ['Position direction', 'Encrypted'], ['Position quantity', 'Encrypted'], ['Notional at entry', 'Encrypted'],
  ['Collateral and free balance', 'Encrypted'], ['PnL, equity and maintenance margin', 'Encrypted'],
  ['Whether an order was accepted', 'Encrypted'], ['Whether a position was liquidated', 'Encrypted'], ['Settlement amount', 'Encrypted'],
  ['Free liquidity in the clearing pool', 'Encrypted from everyone'],
  ['Your wallet address and transaction times', 'Public'], ['Which series you traded, and when', 'Public'],
  ['Entry benchmark of a position', 'Public'], ['Benchmark, contract terms and code', 'Public'],
  ['Amounts you shield or unshield', 'Public'],
];

export function ProtocolPage() {
  return (
    <>
      <header className="page-head">
        <h1>How Obsura works</h1>
        <p className="lede">The clearinghouse computes on ciphertext with Zama FHEVM. It never sees your numbers, and neither does whoever runs it.</p>
      </header>
      <div className="split split-even">
        <section>
          <h2>What others can see</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Information</th><th>Visibility</th></tr></thead>
            <tbody>{VISIBILITY.map(([what, who]) => (
              <tr key={what}><td>{what}</td><td><span className={who === 'Public' ? 'tag' : 'tag tag-sealed'}>{who}</span></td></tr>
            ))}</tbody>
          </table></div>
        </section>
        <section className="prose">
          <h2>From order to settlement</h2>
          <p>Your browser encrypts direction, size and collateral. Zama’s network proves the ciphertexts are well formed, and the clearinghouse checks margin, balance and pool capacity on them without decrypting.</p>
          <p>Every position is fully reserved. The clearing pool sets aside the most a position could win inside the price bounds, so gains are always covered and a loss never exceeds the position’s collateral.</p>
          <p>A margin check looks the same onchain whether or not it closes the position. Anyone can run one, and only the position’s owner can decrypt the outcome.</p>
          <p>After expiry, the first published benchmark becomes the settlement price. Anyone can then settle a position into its owner’s free balance.</p>
          <h2>Limits you should know</h2>
          <p>This is not an anonymity system: your address and activity are visible. The benchmark is simulated and the collateral is a mock token. The contracts have not been audited. When every position has settled, the operator can withdraw the pool and learn the combined result of all traders. With a single trader, that is their result. The confidentiality of your values depends on Zama’s testnet coprocessor and key management network.</p>
        </section>
      </div>
      <section>
        <h2>Contracts</h2>
        <Rows rows={[
          ['Network', `${isLocal ? 'Local development node' : 'BNB Smart Chain testnet'}, chain ID ${chain.id}`],
          ...(deployment
            ? ([
                ['Obsura clearinghouse', <Address value={deployment.clearinghouse} full />],
                ['Simulated H100 benchmark', <Address value={deployment.oracle} full />],
                ['Confidential collateral (cUSDCMock)', <Address value={deployment.collateralToken} full />],
                ['Underlying mock USDC', <Address value={deployment.underlyingToken} full />],
              ] as [string, React.ReactNode][])
            : []),
          ...(isLocal ? [] : zamaContracts.map(([name, value]) => [`Zama ${name}`, <Address value={value} full />] as [string, React.ReactNode])),
        ]} />
      </section>
    </>
  );
}
