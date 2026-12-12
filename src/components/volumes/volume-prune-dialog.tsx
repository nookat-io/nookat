import { DestructiveConfirmDialog } from '../common/destructive-confirm-dialog';
import { formatBytes } from '../../utils/format';
import { Volume, VolumeSizes } from './volume-types';
import { isRemovedByPrune, sizeOf } from './volume-utils';

interface VolumePruneDialogProps {
  volumes: Volume[];
  sizes: VolumeSizes;
  open: boolean;
  isPruning: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

const confirmTextFor = (count: number) => {
  if (count === 0) {
    return 'Nothing to Remove';
  }
  return count === 1 ? 'Remove 1 Volume' : `Remove ${count} Volumes`;
};

export function VolumePruneDialog({
  volumes,
  sizes,
  open,
  isPruning,
  onOpenChange,
  onConfirm,
}: VolumePruneDialogProps) {
  const pruned = volumes.filter(isRemovedByPrune);

  return (
    <DestructiveConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Prune anonymous volumes?"
      consequence="Removes every anonymous volume, the kind Docker creates for a container, that no container uses any more. Named volumes are kept, even when nothing uses them. This cannot be undone."
      itemsLabel="Volumes to remove"
      items={pruned.map(volume => {
        const size = sizeOf(sizes, volume.name);
        return {
          id: volume.name,
          name: volume.name,
          note: size === undefined ? undefined : formatBytes(size),
        };
      })}
      emptyMessage="No unused anonymous volumes to remove."
      confirmText={confirmTextFor(pruned.length)}
      pendingText="Pruning..."
      isPending={isPruning}
      onConfirm={onConfirm}
    />
  );
}
