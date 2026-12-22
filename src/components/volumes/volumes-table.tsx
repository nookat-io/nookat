import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import { Checkbox } from '../ui/checkbox';
import { Volume, VolumeScope, VolumeSizes } from './volume-types';
import { ReactNode, useMemo } from 'react';
import { formatBytes } from '../../utils/format';
import { SkeletonCell, TableSkeletonRows } from '../ui/table-skeleton';
import { ErrorDisplay } from '../ui/error-display';
import { SortableTableHeader } from '../ui/sortable-table-header';
import { useTableSort } from '../../hooks/use-table-sort';
import { VolumeRowActions } from './volume-row-actions';
import { VolumeUsers, sizeOf, usersOf } from './volume-utils';

const SCOPE_LABELS: Record<VolumeScope, string> = {
  [VolumeScope.Empty]: '-',
  [VolumeScope.Local]: 'Local',
  [VolumeScope.Global]: 'Global',
};

const formatScope = (scope?: VolumeScope) =>
  scope ? SCOPE_LABELS[scope] : '-';

const formatSize = (size?: number) =>
  size === undefined ? '-' : formatBytes(size);

const VOLUME_SKELETON: SkeletonCell[] = [
  'checkbox',
  'text',
  'short-text',
  'short-text',
  'short-text',
  'text',
  'action',
];

interface VolumesTableProps {
  selectedVolumes: string[];
  onSelectionChange: (_selected: string[]) => void;
  volumes: Volume[];
  sizes: VolumeSizes;
  users: VolumeUsers;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyState: ReactNode;
}

export function VolumesTable({
  selectedVolumes,
  onSelectionChange,
  volumes,
  sizes,
  users,
  isLoading = false,
  error = null,
  onRetry,
  emptyState,
}: VolumesTableProps) {
  const volumesWithSize = useMemo(
    () =>
      volumes.map(volume => ({ ...volume, size: sizeOf(sizes, volume.name) })),
    [volumes, sizes]
  );

  const { sortedData: sortedVolumes, handleSort } = useTableSort(
    volumesWithSize,
    'name',
    'asc'
  );

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      onSelectionChange(sortedVolumes.map(v => v.name));
    } else {
      onSelectionChange([]);
    }
  };

  const handleSelectVolume = (volumeName: string, checked: boolean) => {
    if (checked) {
      onSelectionChange([...selectedVolumes, volumeName]);
    } else {
      onSelectionChange(selectedVolumes.filter(name => name !== volumeName));
    }
  };

  const totalVolumes = sortedVolumes.length;
  const selectedCount = selectedVolumes.length;
  const isAllSelected = totalVolumes > 0 && selectedCount === totalVolumes;

  const renderTableBody = () => {
    if (isLoading) {
      return (
        <TableSkeletonRows label="Loading volumes..." cells={VOLUME_SKELETON} />
      );
    }

    if (error) {
      return (
        <TableRow>
          <TableCell colSpan={7}>
            <div className="flex items-center justify-center">
              <ErrorDisplay error={error} onRetry={onRetry} showRetry={true} />
            </div>
          </TableCell>
        </TableRow>
      );
    }

    if (sortedVolumes.length === 0) {
      return (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={7}>{emptyState}</TableCell>
        </TableRow>
      );
    }

    return sortedVolumes.map(volume => (
      <TableRow key={volume.name}>
        <TableCell>
          <Checkbox
            checked={selectedVolumes.includes(volume.name)}
            onCheckedChange={value =>
              handleSelectVolume(volume.name, value === true)
            }
          />
        </TableCell>
        <TableCell className="font-medium truncate" title={volume.name}>
          {volume.name}
        </TableCell>
        <TableCell
          className="text-muted-foreground truncate"
          title={volume.driver}
        >
          {volume.driver}
        </TableCell>
        <TableCell className="text-muted-foreground">
          {formatScope(volume.scope)}
        </TableCell>
        <TableCell className="text-muted-foreground whitespace-nowrap">
          {formatSize(volume.size)}
        </TableCell>
        <TableCell
          className="text-muted-foreground text-xs font-mono truncate"
          title={volume.mountpoint}
        >
          {volume.mountpoint}
        </TableCell>
        <TableCell>
          <VolumeRowActions
            volume={volume}
            size={volume.size}
            users={usersOf(users, volume.name)}
          />
        </TableCell>
      </TableRow>
    ));
  };

  return (
    <div className="border rounded-lg overflow-hidden h-full flex flex-col">
      <div className="overflow-x-auto flex-1">
        <Table className="table-fixed h-full">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  checked={isAllSelected}
                  onCheckedChange={handleSelectAll}
                  disabled={totalVolumes === 0}
                />
              </TableHead>
              <SortableTableHeader
                sortKey="name"
                onSort={handleSort}
                className="w-[33%]"
              >
                Name
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="driver"
                onSort={handleSort}
                className="w-[10%]"
              >
                Driver
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="scope"
                onSort={handleSort}
                className="w-[10%]"
              >
                Scope
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="size"
                onSort={handleSort}
                className="w-[12%]"
              >
                Size
              </SortableTableHeader>
              <SortableTableHeader
                sortKey="mountpoint"
                onSort={handleSort}
                className="w-[25%]"
              >
                Mount Point
              </SortableTableHeader>
              <TableHead className="w-[10%] text-left">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="flex-1">{renderTableBody()}</TableBody>
        </Table>
      </div>
    </div>
  );
}
