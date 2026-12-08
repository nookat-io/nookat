import { TableCell, TableRow } from './table';
import { Skeleton } from './skeleton';

export type SkeletonCell =
  'checkbox' | 'text' | 'short-text' | 'badge' | 'action';

const TEXT_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/12', 'w-7/12'];
const SHORT_TEXT_WIDTHS = ['w-20', 'w-14', 'w-24', 'w-16'];

const SKELETON_ROWS = 5;

interface TableSkeletonRowsProps {
  label: string;
  cells: SkeletonCell[];
  rows?: number;
}

export function TableSkeletonRows({
  label,
  cells,
  rows = SKELETON_ROWS,
}: TableSkeletonRowsProps) {
  return Array.from({ length: rows }, (_, row) => (
    <TableRow key={row} className="hover:bg-transparent">
      {cells.map((cell, column) => (
        <TableCell key={column}>
          {row === 0 && column === 0 && (
            <span role="status" className="sr-only">
              {label}
            </span>
          )}
          <div className="flex h-9 items-center">
            {placeholder(cell, row + column)}
          </div>
        </TableCell>
      ))}
    </TableRow>
  ));
}

function placeholder(cell: SkeletonCell, variant: number) {
  switch (cell) {
    case 'checkbox':
      return <Skeleton className="h-4 w-4 rounded-sm" />;
    case 'text':
      return (
        <Skeleton
          className={`h-4 ${TEXT_WIDTHS[variant % TEXT_WIDTHS.length]}`}
        />
      );
    case 'short-text':
      return (
        <Skeleton
          className={`h-4 ${SHORT_TEXT_WIDTHS[variant % SHORT_TEXT_WIDTHS.length]}`}
        />
      );
    case 'badge':
      return <Skeleton className="h-5.5 w-16 rounded-full" />;
    case 'action':
      return <Skeleton className="ml-3 h-4 w-4" />;
  }
}
