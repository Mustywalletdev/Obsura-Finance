import type { ReactNode } from 'react';
import type { ExternalToast } from 'sonner';

/** Shows a toast. The library loads after first paint, with the Toaster. */
export const notify = (kind: 'success' | 'error', message: ReactNode, options?: ExternalToast) =>
  void import('sonner').then(({ toast }) => toast[kind](message, options));
