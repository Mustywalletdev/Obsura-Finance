import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import { EncryptedBadge, Sealed } from './Sealed';

const Feature = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <Card className="feature gap-6 rounded-[1.75rem] p-2 pb-7 shadow-none">
    <CardContent aria-hidden="true" className="grid h-72 place-items-center rounded-[1.35rem] bg-(--panel) px-5">
      {children}
    </CardContent>
    <CardHeader className="px-5">
      <CardTitle className="text-xl font-medium tracking-tight">
        <h3>{title}</h3>
      </CardTitle>
      <CardDescription className="max-w-md text-base">{text}</CardDescription>
    </CardHeader>
  </Card>
);

const Mini = ({ children }: { children: ReactNode }) => (
  <Card className="w-full max-w-sm gap-0 rounded-2xl px-5 py-2 shadow-(--soft)">{children}</Card>
);

const Order = () => (
  <Mini>
    <div className="flex items-center justify-between border-b py-3">
      <span className="font-medium">Your order</span>
      <EncryptedBadge />
    </div>
    {['Direction', 'GPU hours', 'Collateral'].map((label) => (
      <div key={label} className="flex items-center justify-between border-b py-3 last:border-0">
        <span className="text-muted-foreground">{label}</span>
        <Sealed />
      </div>
    ))}
  </Mini>
);

const Checks = () => (
  <Mini>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="px-0">Margin check</TableHead>
          <TableHead className="px-0 text-right">Result</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[14, 9, 2].map((id) => (
          <TableRow key={id}>
            <TableCell className="px-0 py-3 font-medium">Position #{id}</TableCell>
            <TableCell className="px-0 py-3 text-right">
              <EncryptedBadge />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </Mini>
);

const Plot = ({ label, badge, children }: { label: string; badge: string; children: ReactNode }) => (
  <Mini>
    <div className="flex items-center justify-between pt-3 pb-1">
      <span className="font-medium">{label}</span>
      <Badge variant="secondary">{badge}</Badge>
    </div>
    <svg viewBox="0 0 320 140" className="plot mb-3 w-full">
      {children}
    </svg>
  </Mini>
);

const Payoff = () => (
  <Plot label="Your result" badge="Loss is capped">
    <path className="plot-loss" d="M0 72V112H112L160 72z" />
    <path className="plot-gain" d="M160 72L236 8H320V72z" />
    <path className="plot-axis" d="M0 72H320" />
    <path className="plot-line" d="M2 112H112L236 8" pathLength="1" />
    <circle className="plot-dot" cx="112" cy="112" r="5" />
    <text x="0" y="134">
      Price falls
    </text>
    <text x="320" y="134" textAnchor="end">
      Price rises
    </text>
  </Plot>
);

const Settlement = () => (
  <Plot label="H100 price" badge="Public">
    <path className="plot-axis" d="M0 36H320M0 72H320M0 108H320" />
    <path className="plot-expiry" d="M224 4V116" />
    <path className="plot-line" d="M2 92H30V80H58V88H86V66H114V74H142V54H170V62H198V46H236" pathLength="1" />
    <circle className="plot-dot" cx="236" cy="46" r="5" />
    <text className="plot-strong" x="320" y="28" textAnchor="end">
      Settles here
    </text>
    <text x="224" y="134" textAnchor="middle">
      Expiry
    </text>
  </Plot>
);

export const Features = () => (
  <div className="grid gap-4 md:grid-cols-2">
    <Feature
      title="Encrypted in your browser"
      text="Direction, size and collateral are encrypted before the transaction leaves your device."
    >
      <Order />
    </Feature>
    <Feature title="Margin checks that give nothing away" text="A check looks the same onchain whether or not it liquidates the position.">
      <Checks />
    </Feature>
    <Feature title="A worst case you know up front" text="You can never lose more than your collateral and the opening fee.">
      <Payoff />
    </Feature>
    <Feature title="Settled by one public price" text="The first price after expiry settles the series. Nothing physical changes hands.">
      <Settlement />
    </Feature>
  </div>
);
