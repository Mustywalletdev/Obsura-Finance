const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 });
const whole = new Intl.NumberFormat('en-US');

export const formatUsd = (value: bigint | number) => money.format(Number(value) / 1e6);
/** For money that can be spent: rounds down, so the amount shown can always be entered. */
export const formatBalance = (value: bigint) => formatUsd(value - (value % 10_000n));
export const formatSignedUsd = (value: bigint) => (value > 0n ? '+' : '') + formatUsd(value);
export const formatPrice = (value: bigint | number) => price.format(Number(value) / 1e6);
export const formatQuantity = (value: bigint | number) => whole.format(value);
export const formatBps = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
export const shortHex = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

export const formatDate = (seconds: bigint | number) =>
  new Date(Number(seconds) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const formatDateTime = (seconds: bigint | number) =>
  new Date(Number(seconds) * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function formatDuration(seconds: number) {
  const s = Math.abs(Math.round(seconds));
  if (s < 90) return `${s} sec`;
  if (s < 5_400) return `${Math.round(s / 60)} min`;
  if (s < 172_800) return `${Math.round(s / 3_600)} hours`;
  return `${Math.round(s / 86_400)} days`;
}

/** Parses a decimal amount into 6-decimal units. Returns undefined unless it is exact. */
export function parseUsd(input: string): bigint | undefined {
  const match = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(input.trim().replaceAll(',', ''));
  return match ? BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? '').padEnd(6, '0')) : undefined;
}
export function parseQuantity(input: string): bigint | undefined {
  const text = input.trim().replaceAll(',', '');
  return /^\d{1,10}$/.test(text) ? BigInt(text) : undefined;
}
