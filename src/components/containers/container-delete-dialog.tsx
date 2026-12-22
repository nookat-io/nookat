import { DestructiveConfirmDialog } from '../common/destructive-confirm-dialog';
import { Container } from './container-types';
import { formatContainerName, needsForceToDelete } from './container-utils';
import { containerStatus } from './container-status';

interface ContainerDeleteDialogProps {
  containers: Container[];
  open: boolean;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

const titleFor = (count: number, force: boolean) => {
  const verb = force ? 'Force delete' : 'Delete';
  return count === 1
    ? `${verb} this container?`
    : `${verb} ${count} containers?`;
};

const consequenceFor = (count: number, force: boolean) => {
  if (count === 1) {
    return force
      ? 'The container is killed without a graceful shutdown and deleted with the files it wrote outside its volumes. Its volumes are kept. This cannot be undone.'
      : 'The container is deleted with the files it wrote outside its volumes. Its volumes are kept. This cannot be undone.';
  }
  return force
    ? 'Containers that are not stopped are killed without a graceful shutdown, and each container is deleted with the files it wrote outside its volumes. Their volumes are kept. This cannot be undone.'
    : 'Each container is deleted with the files it wrote outside its volumes. Their volumes are kept. This cannot be undone.';
};

const confirmTextFor = (count: number, force: boolean) => {
  const verb = force ? 'Force Delete' : 'Delete';
  return count === 1 ? `${verb} Container` : `${verb} ${count} Containers`;
};

export function ContainerDeleteDialog({
  containers,
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: ContainerDeleteDialogProps) {
  const count = containers.length;
  const force = containers.some(needsForceToDelete);

  return (
    <DestructiveConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title={titleFor(count, force)}
      consequence={consequenceFor(count, force)}
      itemsLabel="Containers to delete"
      items={containers.map(container => ({
        id: container.id,
        name: formatContainerName(container),
        note: needsForceToDelete(container)
          ? containerStatus(container.state).label
          : undefined,
      }))}
      confirmText={confirmTextFor(count, force)}
      pendingText="Deleting..."
      isPending={isDeleting}
      onConfirm={onConfirm}
    />
  );
}
