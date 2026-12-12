import { Button } from '../ui/button';
import {
  BrushCleaning,
  Play,
  Square,
  RotateCcw,
  Pause,
  Play as ResumeIcon,
} from 'lucide-react';
import { Container } from './container-types';
import {
  asksBeforeDeleting,
  canDeleteContainer,
  canPauseContainer,
  canRestartContainer,
  canResumeContainer,
  canStartContainer,
  canStopContainer,
  needsForceToDelete,
} from './container-utils';
import { useState } from 'react';
import { ContainerActionService } from './container-actions-service';
import { ContainerPruneDialog } from './container-prune-dialog';
import { ContainerDeleteDialog } from './container-delete-dialog';
import { DeleteSelectedButton } from '../common/delete-selected-button';

interface ContainerActionsProps {
  selectedContainers: string[];
  containers: Container[];
  onSelectionChange?: (selected: string[]) => void;
}

export function ContainerActions({
  selectedContainers,
  containers,
  onSelectionChange,
}: ContainerActionsProps) {
  const [isLoading, setIsLoading] = useState<string | null>(null);
  const [pruneDialogOpen, setPruneDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [idsToDelete, setIdsToDelete] = useState<string[]>([]);

  const containersWithIds = (ids: string[]) =>
    ids.flatMap(id => containers.filter(container => container.id === id));

  const selectedContainerData = containersWithIds(selectedContainers);
  const deletable = selectedContainerData.filter(canDeleteContainer);
  const selectionToDelete = containersWithIds(idsToDelete);
  const containersToDelete = selectionToDelete.filter(canDeleteContainer);

  const anySelected = (predicate: (container: Container) => boolean) =>
    selectedContainerData.some(predicate);

  const canStart = anySelected(canStartContainer);
  const canStop = anySelected(canStopContainer);
  const canPause = anySelected(canPauseContainer);
  const canResume = anySelected(canResumeContainer);
  const canRestart = anySelected(canRestartContainer);

  if (deleteDialogOpen && containersToDelete.length === 0) {
    setDeleteDialogOpen(false);
  }

  const handleAction = async (
    action: () => Promise<unknown>,
    actionName: string
  ) => {
    setIsLoading(actionName);
    try {
      await action();
    } finally {
      setIsLoading(null);
    }
  };

  const handleStart = () =>
    handleAction(
      () => ContainerActionService.bulkStartContainers(selectedContainerData),
      'start'
    );

  const handleStop = () =>
    handleAction(
      () => ContainerActionService.bulkStopContainers(selectedContainerData),
      'stop'
    );

  const handlePause = () =>
    handleAction(
      () => ContainerActionService.bulkPauseContainers(selectedContainerData),
      'pause'
    );

  const handleResume = () =>
    handleAction(
      () => ContainerActionService.bulkResumeContainers(selectedContainerData),
      'resume'
    );

  const handleRestart = () =>
    handleAction(
      () => ContainerActionService.bulkRestartContainers(selectedContainerData),
      'restart'
    );

  const deleteContainers = (targets: Container[]) =>
    handleAction(async () => {
      const deletedIds = await ContainerActionService.bulkDeleteContainers(
        targets,
        targets.some(needsForceToDelete)
      );
      setDeleteDialogOpen(false);
      onSelectionChange?.(
        selectedContainers.filter(id => !deletedIds.includes(id))
      );
    }, 'delete');

  const handleDelete = () => {
    if (asksBeforeDeleting(deletable)) {
      setIdsToDelete(selectedContainers);
      setDeleteDialogOpen(true);
    } else {
      deleteContainers(selectedContainerData);
    }
  };

  const handlePrune = () =>
    handleAction(async () => {
      await ContainerActionService.pruneContainers();
      setPruneDialogOpen(false);
    }, 'prune');

  if (selectedContainers.length === 0) {
    return (
      <>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setPruneDialogOpen(true)}
          disabled={isLoading === 'prune'}
        >
          <BrushCleaning className="mr-2 h-4 w-4" />
          {isLoading === 'prune' ? 'Pruning...' : 'Prune Stopped'}
        </Button>
        <ContainerPruneDialog
          containers={containers}
          open={pruneDialogOpen}
          isPruning={isLoading === 'prune'}
          onOpenChange={setPruneDialogOpen}
          onConfirm={handlePrune}
        />
      </>
    );
  }

  return (
    <>
      {canStart && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleStart}
          disabled={isLoading === 'start'}
        >
          <Play className="mr-2 h-4 w-4" />
          {isLoading === 'start' ? 'Starting...' : 'Start'}
        </Button>
      )}

      {canStop && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleStop}
          disabled={isLoading === 'stop'}
        >
          <Square className="mr-2 h-4 w-4" />
          {isLoading === 'stop' ? 'Stopping...' : 'Stop'}
        </Button>
      )}

      {canPause && (
        <Button
          variant="outline"
          size="sm"
          onClick={handlePause}
          disabled={isLoading === 'pause'}
        >
          <Pause className="mr-2 h-4 w-4" />
          {isLoading === 'pause' ? 'Pausing...' : 'Pause'}
        </Button>
      )}

      {canResume && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleResume}
          disabled={isLoading === 'resume'}
        >
          <ResumeIcon className="mr-2 h-4 w-4" />
          {isLoading === 'resume' ? 'Resuming...' : 'Resume'}
        </Button>
      )}

      {canRestart && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleRestart}
          disabled={isLoading === 'restart'}
        >
          <RotateCcw className="mr-2 h-4 w-4" />
          {isLoading === 'restart' ? 'Restarting...' : 'Restart'}
        </Button>
      )}

      {deletable.length > 0 && (
        <DeleteSelectedButton
          label={deletable.some(needsForceToDelete) ? 'Force Delete' : 'Delete'}
          isDeleting={isLoading === 'delete'}
          onClick={handleDelete}
        />
      )}

      <ContainerDeleteDialog
        containers={containersToDelete}
        open={deleteDialogOpen}
        isDeleting={isLoading === 'delete'}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={() => deleteContainers(selectionToDelete)}
      />
    </>
  );
}
