import { Halftone } from '../components/Halftone';

export function NotDeployed() {
  return (
    <section className="hero">
      <Halftone />
      <h1>Trading isn’t live yet</h1>
      <p>
        Obsura will offer private futures on the price of GPU time, AI tokens and electricity. Its contracts are not on BNB testnet yet, so
        there is nothing to trade.
      </p>
      <a className="button button-large" href="#/protocol">
        See how it works
      </a>
    </section>
  );
}

export function NotFound() {
  return (
    <section className="card empty">
      <h1>Page not found</h1>
      <p>This link does not match any page. It may be mistyped or out of date.</p>
      <a className="button" href="#/">
        Go to the market
      </a>
    </section>
  );
}
