import { Dialog } from '../ui/dialog';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DeletionList } from '../common/deletion-list';

interface VolumeDeleteDialogProps {
  names: string[];
  open: boolean;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function VolumeDeleteDialog({
  names,
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: VolumeDeleteDialogProps) {
  const count = names.length;
  const single = count === 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <ConfirmDialog
        title={single ? 'Delete this volume?' : `Delete ${count} volumes?`}
        description={
          <>
            <p>
              {single
                ? 'The volume is deleted with every file in it. This cannot be undone.'
                : 'The volumes are deleted with every file in them. This cannot be undone.'}
            </p>
            <DeletionList items={names.map(name => ({ id: name, name }))} />
          </>
        }
        confirmText={
          isDeleting
            ? 'Deleting...'
            : single
              ? 'Delete Volume'
              : `Delete ${count} Volumes`
        }
        onConfirm={onConfirm}
        onCancel={() => onOpenChange(false)}
        confirmDisabled={isDeleting}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    </Dialog>
  );
}
