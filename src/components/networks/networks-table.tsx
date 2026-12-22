import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import { Checkbox } from '../ui/checkbox';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Trash2, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { RelativeTime } from '../ui/relative-time';
import { Network, isSystemNetwork } from './network-types';
import { removeNetwork } from './network-actions-service';
import { toast } from 'sonner';
import { ReactNode, useMemo, useState } from 'react';
import { SkeletonCell, TableSkeletonRows } from '../ui/table-skeleton';
import { ErrorDisplay } from '../ui/error-display';
import { SortableTableHeader } from '../ui/sortable-table-header';
import { useTableSort } from '../../hooks/use-table-sort';
import { errorMessage } from '../../utils/error-message';

const NETWORK_SKELETON: SkeletonCell[] = [
  'checkbox',
  'text',
  'short-text',
  'short-text',
  'short-text',
  'short-text',
  'badge',
  'action',
];

interface NetworksTableProps {
  selectedNetworks: string[];
  onSelectionChange: (_selected: string[]) => void;
  networks: Network[];
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyState: ReactNode;
}

export function NetworksTable({
  selectedNetworks,
  onSelectionChange,
  networks,
  isLoading = false,
  error = null,
  onRetry,
  emptyState,
}: NetworksTableProps) {
  const [deletingNetworks, setDeletingNetworks] = useState<Set<string>>(
    new Set()
  );

  const networksWithType = useMemo(
    () =>
      networks.map(network => ({
        ...network,
        isSystem: isSystemNetwork(network),
      })),
    [networks]
  );

  const { sortedData: sortedNetworks, handleSort } = useTableSort(
    networksWithType,
    'name',
    'asc'
  );

  const selectableNetworks = sortedNetworks.filter(n => !isSystemNetwork(n));

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      onSelectionChange(selectableNetworks.map(n => n.name));
    } else {
      onSelectionChange([]);
    }
  };

  const handleSelectNetwork = (networkName: string, checked: boolean) => {
    if (checked) {
      onSelectionChange([...selectedNetworks, networkName]);
    } else {
      onSelectionChange(selectedNetworks.filter(name => name !== networkName));
    }
  };

  const handleDeleteNetwork = async (networkName: string) => {
    setDeletingNetworks(prev => new Set(prev).add(networkName));
    try {
      await removeNetwork(networkName);
      toast.success(`Successfully deleted network "${networkName}"`);
    } catch (error) {
      console.error('Failed to delete network:', error);
      toast.error(errorMessage(error, 'Failed to delete network'));
    } finally {
      setDeletingNetworks(prev => {
        const newSet = new Set(prev);
        newSet.delete(networkName);
        return newSet;
      });
    }
  };

  const renderTableBody = () => {
    if (isLoading) {
      return (
        <TableSkeletonRows
          label="Loading networks..."
          cells={NETWORK_SKELETON}
        />
      );
    }

    if (error) {
      return (
        <TableRow>
          <TableCell colSpan={8}>
            <div className="flex items-center justify-center">
              <ErrorDisplay error={error} onRetry={onRetry} showRetry={true} />
            </div>
          </TableCell>
        </TableRow>
      );
    }

    if (sortedNetworks.length === 0) {
      return (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={8}>{emptyState}</TableCell>
        </TableRow>
      );
    }

    return sortedNetworks.map(network => {
      const isSystem = isSystemNetwork(network);
      const createdDate = network.created
        ? (() => {
            try {
              const date = new Date(network.created);
              return isNaN(date.getTime()) ? null : date;
            } catch {
              return null;
            }
          })()
        : null;

      return (
        <TableRow key={network.id}>
          <TableCell>
            {!isSystem && (
              <Checkbox
                checked={selectedNetworks.includes(network.name)}
                onCheckedChange={checked =>
                  handleSelectNetwork(network.name, checked as boolean)
                }
              />
            )}
          </TableCell>
          <TableCell className="font-medium truncate" title={network.name}>
            {network.name}
          </TableCell>
          <TableCell className="text-muted-foreground">
            {network.driver}
          </TableCell>
          <TableCell className="text-muted-foreground">
            {createdDate ? <RelativeTime date={createdDate} /> : '-'}
          </TableCell>
          <TableCell
            className="text-muted-foreground text-xs font-mono truncate"
            title={network.subnet}
          >
            {network.subnet || '-'}
          </TableCell>
          <TableCell
            className="text-muted-foreground text-xs font-mono truncate"
            title={network.gateway}
          >
            {network.gateway || '-'}
          </TableCell>
          <TableCell>
            <Badge variant={isSystem ? 'outline' : 'default'}>
              {isSystem ? 'System' : 'Custom'}
            </Badge>
          </TableCell>
          <TableCell>
            <DropdownMenu>
              <DropdownMenuTrigger asChild disabled={isSystem}>
                <Button variant="ghost" size="sm" aria-label="Network actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  disabled={
                    network.in_use || deletingNetworks.has(network.name)
                  }
                  onClick={() => handleDeleteNetwork(network.name)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {deletingNetworks.has(network.name)
                    ? 'Deleting...'
                    : 'Delete'}
                </DropdownMenuItem>
                {network.in_use && (
                  <DropdownMenuLabel
                    inset
                    className="pt-0 text-xs font-normal text-muted-foreground"
                  >
                    In use by a running container
                  </DropdownMenuLabel>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </TableCell>
        </TableRow>
      );
    });
  };

  return (
    <div className="border rounded-lg overflow-hidden h-full flex flex-col">
      <div className="overflow-x-auto flex-1">
        <Table className="table-fixed h-full">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  checked={
                    selectedNetworks.length > 0 &&
                    selectedNetworks.length === selectableNetworks.length
                  }
                  onCheckedChange={value => handleSelectAll(value === true)}
                  disabled={selectableNetworks.length === 0}
                />
              </TableHead>
              <SortableTableHeader
                sortKey="name"
                onSort={handleSort}
                className="w-[25%]"
              >
                Name
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="driver"
                onSort={handleSort}
                className="w-[9%]"
              >
                Driver
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="created"
                onSort={handleSort}
                className="w-[16%]"
              >
                Created
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="subnet"
                onSort={handleSort}
                className="w-[16%]"
              >
                Subnet
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="gateway"
                onSort={handleSort}
                className="w-[14%]"
              >
                Gateway
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="isSystem"
                onSort={handleSort}
                className="w-[11%]"
              >
                Type
              </SortableTableHeader>
              <TableHead className="w-[9%]">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="flex-1">{renderTableBody()}</TableBody>
        </Table>
      </div>
    </div>
  );
}
