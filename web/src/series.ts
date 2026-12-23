import type { Market } from './chain';

/** "90-day series", or "1-hour demo series" for anything shorter than a day. */
export const seriesName = (market: Market) => {
  const seconds = Number(market.params.duration);
  if (seconds >= 86_400) return `${Math.round(seconds / 86_400)}-day series`;
  return `${seconds >= 3_600 ? `${Math.round(seconds / 3_600)}-hour` : `${Math.round(seconds / 60)}-minute`} demo series`;
};

/** "H100" for "NVIDIA H100". Other resources keep their name. */
export const shortName = (resource: string) => resource.replace(/^NVIDIA /, '');
export const slug = (resource: string) => shortName(resource).toLowerCase().replaceAll(' ', '-');
/** The unit after an amount: "5,000 GPU hours", "250 MWh", "20 million tokens". */
export const units = (unit: string) => (unit === 'GPU hour' ? 'GPU hours' : unit);
