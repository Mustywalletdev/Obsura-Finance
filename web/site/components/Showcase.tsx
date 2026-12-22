import { Eye, EyeOff, LockKeyhole, LockOpen } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { Sealed } from './Sealed';

const POSITIONS = [
  { id: 1, side: 'Long', hours: '1,000', entry: '$2.40', pnl: '+$240.00' },
  { id: 2, side: 'Short', hours: '500', entry: '$2.75', pnl: '+$55.00' },
];

function Phone({ owner }: { owner: boolean }) {
  const amount = (value: string, size?: string): ReactNode => (owner ? value : <Sealed size={size} />);
  return (
    <div className="mx-auto w-full max-w-[20rem] rounded-[2.75rem] bg-foreground p-2 shadow-(--lift)">
      <div className="grid gap-3 overflow-hidden rounded-[2.25rem] bg-background p-4 pb-5">
        <div className="mx-auto h-6 w-24 rounded-full bg-foreground" aria-hidden="true" />
        <div className="flex h-8 items-center justify-between px-1">
          <strong className="text-lg font-medium">Portfolio</strong>
          <Badge variant={owner ? 'default' : 'outline'}>
            {owner ? <LockOpen aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
            {owner ? 'Decrypted' : 'Encrypted'}
          </Badge>
        </div>
        <Card className="gap-1 rounded-2xl p-4 shadow-none">
          <CardDescription>Equity</CardDescription>
          <p className="flex h-10 items-center text-3xl font-medium tracking-tight">{amount('$1,195.00', 'size-2.5')}</p>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Card className="gap-1 rounded-2xl p-4 shadow-none">
            <CardDescription>PnL</CardDescription>
            <p className={owner ? 'h-6 font-medium text-(--gain)' : 'h-6'}>{amount('+$295.00')}</p>
          </Card>
          <Card className="gap-1 rounded-2xl p-4 shadow-none">
            <CardDescription>Balance</CardDescription>
            <p className="h-6 font-medium">{amount('$2,100.00')}</p>
          </Card>
        </div>
        <Card className="gap-0 rounded-2xl px-4 py-1 shadow-none">
          {POSITIONS.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 border-b py-3 last:border-0">
              <div>
                <p className="font-medium">H100 #{p.id}</p>
                <p className="text-xs text-muted-foreground">Entry {p.entry}</p>
              </div>
              <div className="text-right">
                <p className={owner ? 'h-6 font-medium text-(--gain)' : 'h-6'}>{amount(p.pnl)}</p>
                <p className="h-5 text-xs text-muted-foreground">{owner ? `${p.side}, ${p.hours} hours` : 'Side and size hidden'}</p>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

const Reader = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <Card className="gap-3 rounded-3xl py-5">
    <CardHeader className="gap-3 px-5">
      <span className="grid size-10 place-items-center rounded-full bg-foreground text-background [&_svg]:size-5">{icon}</span>
      <CardTitle className="text-lg font-medium">{title}</CardTitle>
    </CardHeader>
    <CardContent className="px-5 text-muted-foreground">{children}</CardContent>
  </Card>
);

export function Showcase() {
  return (
    <Tabs defaultValue="you" className="gap-6">
      <TabsList aria-label="Who is looking" className="mx-auto h-auto! rounded-full border bg-card p-1">
        {[
          ['you', 'You'],
          ['others', 'Everyone else'],
        ].map(([value, label]) => (
          <TabsTrigger
            key={value}
            value={value}
            className="h-11 min-w-32 rounded-full bg-transparent px-5 text-muted-foreground data-[state=active]:bg-foreground data-[state=active]:text-background"
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="grid items-center gap-6 rounded-[2rem] bg-(--panel) p-4 py-8 sm:p-10 lg:grid-cols-[1fr_auto_1fr] lg:gap-12">
        <div className="contents lg:block">
          <Reader icon={<Eye aria-hidden="true" />} title="You sign, then read">
            A free signature decrypts your numbers in this browser. No gas, no transaction.
          </Reader>
        </div>
        <div className="-order-1 w-full lg:order-none lg:w-80">
          <TabsContent value="you">
            <Phone owner />
          </TabsContent>
          <TabsContent value="others">
            <Phone owner={false} />
          </TabsContent>
        </div>
        <Reader icon={<EyeOff aria-hidden="true" />} title="Others see that it exists">
          The position number, entry price and your address are public. Direction and amounts are ciphertext.
        </Reader>
      </div>
    </Tabs>
  );
}
