import { Button } from '../ui/button';
import { BrushCleaning } from 'lucide-react';
import { useState } from 'react';
import { VolumeActionService } from './volume-actions-service';
import { VolumeDeleteDialog } from './volume-delete-dialog';
import { VolumePruneDialog } from './volume-prune-dialog';
import { Volume, VolumeSizes } from './volume-types';
import { VolumeUsers, deletableVolumes } from './volume-utils';
import { DeleteSelectedButton } from '../common/delete-selected-button';

interface VolumeActionsProps {
  selectedVolumes: string[];
  volumes: Volume[];
  sizes: VolumeSizes;
  users: VolumeUsers;
  onSelectionChange?: (selected: string[]) => void;
}

type ActionType = 'delete' | 'prune';

export function VolumeActions({
  selectedVolumes,
  volumes,
  sizes,
  users,
  onSelectionChange,
}: VolumeActionsProps) {
  const [isLoading, setIsLoading] = useState<ActionType | null>(null);
  const [pruneDialogOpen, setPruneDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [namesToDelete, setNamesToDelete] = useState<string[]>([]);

  const volumesNamed = (names: string[]) =>
    names.flatMap(name => volumes.filter(volume => volume.name === name));
  const volumesToDelete = volumesNamed(namesToDelete);

  if (deleteDialogOpen && volumesToDelete.length === 0) {
    setDeleteDialogOpen(false);
  }

  const handleAction = async (
    action: () => Promise<void>,
    actionType: ActionType
  ) => {
    setIsLoading(actionType);
    try {
      await action();
    } finally {
      setIsLoading(null);
    }
  };

  const askToDelete = () => {
    setNamesToDelete(selectedVolumes);
    setDeleteDialogOpen(true);
  };

  const handleDelete = () =>
    handleAction(async () => {
      const deletedNames = await VolumeActionService.bulkRemoveVolumes(
        deletableVolumes(volumesToDelete).map(volume => volume.name)
      );
      setDeleteDialogOpen(false);
      onSelectionChange?.(
        selectedVolumes.filter(name => !deletedNames.includes(name))
      );
    }, 'delete');

  const handlePrune = () =>
    handleAction(async () => {
      await VolumeActionService.pruneVolumes();
      setPruneDialogOpen(false);
    }, 'prune');

  if (selectedVolumes.length === 0) {
    return (
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setPruneDialogOpen(true)}
          disabled={isLoading === 'prune'}
        >
          <BrushCleaning className="mr-2 h-4 w-4" />
          {isLoading === 'prune' ? 'Pruning...' : 'Prune Unused'}
        </Button>
        <VolumePruneDialog
          volumes={volumes}
          sizes={sizes}
          open={pruneDialogOpen}
          isPruning={isLoading === 'prune'}
          onOpenChange={setPruneDialogOpen}
          onConfirm={handlePrune}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <DeleteSelectedButton
        isDeleting={isLoading === 'delete'}
        onClick={askToDelete}
      />
      <VolumeDeleteDialog
        volumes={volumesToDelete}
        sizes={sizes}
        users={users}
        open={deleteDialogOpen}
        isDeleting={isLoading === 'delete'}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={handleDelete}
      />
    </div>
  );
}
