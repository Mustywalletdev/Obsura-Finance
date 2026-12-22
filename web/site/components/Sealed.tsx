import { LockKeyhole } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

/** What an amount looks like to anyone but its owner. */
export const Sealed = ({ size = 'size-1.5' }: { size?: string }) => (
  <span className="inline-flex items-center gap-1 align-middle text-foreground/45">
    <span className="sr">Encrypted</span>
    {[0, 1, 2, 3, 4].map((i) => (
      <span key={i} aria-hidden="true" className={`${size} rounded-full bg-current`} />
    ))}
  </span>
);

export const EncryptedBadge = () => (
  <Badge variant="secondary">
    <LockKeyhole aria-hidden="true" />
    Encrypted
  </Badge>
);
