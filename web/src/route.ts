import { useSyncExternalStore } from 'react';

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
