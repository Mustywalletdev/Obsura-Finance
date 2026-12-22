import type { Market } from './chain';

/** "30-day series", or "1-hour demo series" for anything shorter than a day. */
export const seriesName = (market: Market) => {
  const seconds = Number(market.params.duration);
  if (seconds >= 86_400) return `${Math.round(seconds / 86_400)}-day series`;
  return `${seconds >= 3_600 ? `${Math.round(seconds / 3_600)}-hour` : `${Math.round(seconds / 60)}-minute`} demo series`;
};
