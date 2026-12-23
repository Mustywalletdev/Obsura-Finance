/** Contract arithmetic mirrored for previews. The clearinghouse is authoritative and computes under FHE. */
export type Terms = {
  initialMarginBps: number;
  maintenanceMarginBps: number;
  feeBps: number;
  liquidationFeeBps: number;
};

const perUnit = (price: bigint, bps: number) => (price * BigInt(bps) + 9_999n) / 10_000n;

export function previewOrder(terms: Terms, side: 'long' | 'short', quantity: bigint, price: bigint, collateral: bigint) {
  const initialMargin = quantity * perUnit(price, terms.initialMarginBps);
  return {
    notional: quantity * price,
    initialMargin,
    maintenanceMargin: maintenanceMargin(terms, quantity, price),
    fee: quantity * perUnit(price, terms.feeBps),
    liquidationPrice: liquidationPrice(terms, side, quantity, price, collateral),
  };
}

export const maintenanceMargin = (terms: Terms, quantity: bigint, price: bigint) => quantity * perUnit(price, terms.maintenanceMarginBps);

/** Benchmark at which equity meets maintenance margin, or undefined if that price is not positive. */
export function liquidationPrice(terms: Terms, side: 'long' | 'short', quantity: bigint, entry: bigint, collateral: bigint) {
  if (quantity === 0n || collateral === 0n) return undefined;
  const perHour = Number(collateral) / Number(quantity);
  const maintenance = terms.maintenanceMarginBps / 10_000;
  const value = side === 'long' ? (Number(entry) - perHour) / (1 - maintenance) : (Number(entry) + perHour) / (1 + maintenance);
  return value > 0 ? BigInt(Math.round(value)) : undefined;
}
