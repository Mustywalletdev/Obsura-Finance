import { useSyncExternalStore } from 'react';

const phone = matchMedia('(max-width: 47.99rem)');

/** True below the tablet breakpoint in styles.css. */
export const useIsPhone = () =>
  useSyncExternalStore(
    (notify) => {
      phone.addEventListener('change', notify);
      return () => phone.removeEventListener('change', notify);
    },
    () => phone.matches,
  );
