import { DestructiveConfirmDialog } from '../common/destructive-confirm-dialog';
import { DeletionListItem } from '../common/deletion-list';
import { formatBytes } from '../../utils/format';
import { Volume, VolumeSizes } from './volume-types';
import {
  VolumeUsers,
  deletableVolumes,
  isAnonymousVolume,
  sizeOf,
  usersOf,
} from './volume-utils';

interface VolumeDeleteDialogProps {
  volumes: Volume[];
  sizes: VolumeSizes;
  users: VolumeUsers;
  open: boolean;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

const titleFor = (deleting: number, kept: number) => {
  if (deleting === 0) {
    return kept === 1 ? 'This volume is in use' : 'These volumes are in use';
  }
  return deleting === 1 ? 'Delete this volume?' : `Delete ${deleting} volumes?`;
};

const consequenceFor = (deleting: number) => {
  if (deleting === 0) {
    return 'Docker deletes a volume only when no container uses it, running or stopped. Delete those containers first.';
  }
  return deleting === 1
    ? 'The volume is deleted with every file in it. This cannot be undone.'
    : 'The volumes are deleted with every file in them. This cannot be undone.';
};

const confirmTextFor = (deleting: number) => {
  if (deleting === 0) {
    return 'Nothing to Delete';
  }
  return deleting === 1 ? 'Delete Volume' : `Delete ${deleting} Volumes`;
};

const confirmPhraseFor = (deleting: Volume[]) => {
  if (deleting.every(isAnonymousVolume)) {
    return undefined;
  }
  return deleting.length === 1
    ? deleting[0].name
    : `delete ${deleting.length} volumes`;
};

const usedBy = (names: string[]) =>
  names.length === 0 ? 'Used by a container' : `Used by ${names.join(', ')}`;

export function VolumeDeleteDialog({
  volumes,
  sizes,
  users,
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: VolumeDeleteDialogProps) {
  const deleting = deletableVolumes(volumes);
  const kept = volumes.filter(volume => volume.in_use);

  const sizeNote = (volume: Volume) => {
    const size = sizeOf(sizes, volume.name);
    return size === undefined ? undefined : formatBytes(size);
  };

  const keptItems: DeletionListItem[] = kept.map(volume => ({
    id: volume.name,
    name: volume.name,
    note: sizeNote(volume),
    detail: usedBy(usersOf(users, volume.name)),
  }));

  return (
    <DestructiveConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title={titleFor(deleting.length, kept.length)}
      consequence={consequenceFor(deleting.length)}
      itemsLabel="Volumes to delete"
      items={deleting.map(volume => ({
        id: volume.name,
        name: volume.name,
        note: sizeNote(volume),
      }))}
      kept={{
        heading:
          deleting.length === 0
            ? undefined
            : `Kept because a container uses ${kept.length === 1 ? 'it' : 'them'}`,
        label: 'Volumes in use',
        items: keptItems,
      }}
      confirmPhrase={confirmPhraseFor(deleting)}
      confirmText={confirmTextFor(deleting.length)}
      pendingText="Deleting..."
      isPending={isDeleting}
      onConfirm={onConfirm}
    />
  );
}
