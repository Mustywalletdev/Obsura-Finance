import { useSyncExternalStore } from 'react';

// Pages swap in place, so the browser cannot restore the scroll position of a history entry itself.
history.scrollRestoration = 'manual';
const positions = new Map<number, number>();
const entry = (): number => {
  const known = (history.state as { entry?: number } | null)?.entry;
  if (known !== undefined) return known;
  const id = Date.now();
  history.replaceState({ entry: id }, '');
  return id;
};
let current = entry();
addEventListener('hashchange', () => {
  current = entry();
});
addEventListener('scroll', () => positions.set(current, scrollY), { passive: true });

/** Where this history entry was scrolled to when it was last left. */
export const returnTo = () => positions.get(current) ?? 0;

const subscribe = (notify: () => void) => {
  addEventListener('hashchange', notify);
  return () => removeEventListener('hashchange', notify);
};

/** Hash routes, so deep links work from any static host. `#/position/3` gives `['position', '3']`. */
export function useRoute(): [page: string, argument: string | undefined] {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [page = '', argument] = hash.replace(/^#\/?/, '').split('/');
  return [page, argument || undefined];
}
export const go = (path: string) => {
  location.hash = `#/${path}`;
};
