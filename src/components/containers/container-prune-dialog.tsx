import { DestructiveConfirmDialog } from '../common/destructive-confirm-dialog';
import { Container } from './container-types';
import { deletesWithoutForce, formatContainerName } from './container-utils';
import { containerStatus } from './container-status';

interface ContainerPruneDialogProps {
  containers: Container[];
  open: boolean;
  isPruning: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

const confirmTextFor = (count: number) => {
  if (count === 0) {
    return 'Nothing to Remove';
  }
  return count === 1 ? 'Remove 1 Container' : `Remove ${count} Containers`;
};

export function ContainerPruneDialog({
  containers,
  open,
  isPruning,
  onOpenChange,
  onConfirm,
}: ContainerPruneDialogProps) {
  const stopped = containers.filter(deletesWithoutForce);

  return (
    <DestructiveConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Prune stopped containers?"
      consequence="Every stopped container is deleted with the files it wrote outside its volumes. Their volumes are kept. This cannot be undone."
      itemsLabel="Containers to remove"
      items={stopped.map(container => ({
        id: container.id,
        name: formatContainerName(container),
        note: containerStatus(container.state).label,
      }))}
      emptyMessage="No stopped containers to remove."
      confirmText={confirmTextFor(stopped.length)}
      pendingText="Pruning..."
      isPending={isPruning}
      onConfirm={onConfirm}
    />
  );
}
