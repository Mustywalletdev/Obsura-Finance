import { Eye, LockKeyhole } from 'lucide-react';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const HIDDEN = ['Long or short', 'GPU hours', 'Collateral', 'Liquidation price', 'Profit or loss'];
const SHOWN = ['Wallet address', 'Time and entry price'];

const Mark = ({ hidden }: { hidden?: boolean }) => (
  <span className="inline-flex items-center gap-2">
    {hidden ? (
      <LockKeyhole className="size-4 max-sm:hidden" aria-hidden="true" />
    ) : (
      <Eye className="size-4 text-muted-foreground max-sm:hidden" aria-hidden="true" />
    )}
    {hidden ? 'Hidden' : 'Visible'}
  </span>
);

/** What a rival can read about one trade on a market with public positions, and on Obsura. */
export const Compare = () => (
  <div className="rounded-[1.75rem] bg-card px-4 py-3 sm:px-8 sm:py-5">
    <Table className="text-sm sm:text-base">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-14 px-0 pr-3 whitespace-normal">
            <span className="sr">What a rival sees</span>
          </TableHead>
          <TableHead className="px-0 pr-3 whitespace-normal!">Public positions</TableHead>
          <TableHead className="px-0 whitespace-normal!">Obsura</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...HIDDEN, ...SHOWN].map((label) => (
          <TableRow key={label} className="hover:bg-transparent">
            <th scope="row" className="border-0! py-4 pr-3 text-left text-[length:inherit]! font-normal whitespace-normal!">
              {label}
            </th>
            <TableCell className="px-0 py-4 pr-3 text-muted-foreground">
              <Mark />
            </TableCell>
            <TableCell className={HIDDEN.includes(label) ? 'px-0 py-4 font-medium' : 'px-0 py-4 text-muted-foreground'}>
              <Mark hidden={HIDDEN.includes(label)} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </div>
);
