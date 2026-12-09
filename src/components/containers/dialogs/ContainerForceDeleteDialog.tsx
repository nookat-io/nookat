import { Dialog } from '../../ui/dialog';
import { ConfirmDialog } from '../../common/ConfirmDialog';
import { DeletionList } from '../../common/deletion-list';
import { Container } from '../container-types';
import { formatContainerName, needsForceToDelete } from '../container-utils';
import { containerStatus } from '../container-status';

interface ContainerForceDeleteDialogProps {
  containers: Container[];
  open: boolean;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function ContainerForceDeleteDialog({
  containers,
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: ContainerForceDeleteDialogProps) {
  const count = containers.length;
  const single = count === 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ConfirmDialog
        title={
          single
            ? 'Force delete this container?'
            : `Force delete ${count} containers?`
        }
        description={
          <>
            <p>
              {single
                ? 'The container is killed without a graceful shutdown and deleted with the files it wrote outside its volumes. Its volumes are kept. This cannot be undone.'
                : 'Containers that are not stopped are killed without a graceful shutdown, and each container is deleted with the files it wrote outside its volumes. Their volumes are kept. This cannot be undone.'}
            </p>
            <DeletionList
              items={containers.map(container => ({
                id: container.id,
                name: formatContainerName(container),
                note: needsForceToDelete(container)
                  ? containerStatus(container.state).label
                  : undefined,
              }))}
            />
          </>
        }
        confirmText={
          isDeleting
            ? 'Deleting...'
            : single
              ? 'Force Delete Container'
              : `Force Delete ${count} Containers`
        }
        onConfirm={onConfirm}
        onCancel={() => onOpenChange(false)}
        confirmDisabled={isDeleting}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    </Dialog>
  );
}
