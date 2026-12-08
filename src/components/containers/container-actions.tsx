import { Button } from '../ui/button';
import {
  Play,
  Square,
  RotateCcw,
  Trash2,
  Pause,
  Play as ResumeIcon,
} from 'lucide-react';
import { Container } from './container-types';
import {
  canDeleteContainer,
  canPauseContainer,
  canRestartContainer,
  canResumeContainer,
  canStartContainer,
  canStopContainer,
  isContainerRunning,
} from './container-utils';
import { useState } from 'react';
import { ContainerActionService } from './container-actions-service';
import { ContainerPruneConfirmDialog } from './dialogs/ContainerPruneConfirmDialog';
import { ContainerForceDeleteDialog } from './dialogs/ContainerForceDeleteDialog';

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
  const [forceDeleteDialogOpen, setForceDeleteDialogOpen] = useState(false);
  const [containersToForceDelete, setContainersToForceDelete] = useState<
    Container[]
  >([]);

  const selectedContainerData = selectedContainers.flatMap(id =>
    containers.filter(container => container.id === id)
  );

  const allSelected = (predicate: (container: Container) => boolean) =>
    selectedContainerData.length > 0 && selectedContainerData.every(predicate);

  const canStart = allSelected(canStartContainer);
  const canStop = allSelected(canStopContainer);
  const canPause = allSelected(canPauseContainer);
  const canResume = allSelected(canResumeContainer);
  const canRestart = allSelected(canRestartContainer);
  const canDelete = allSelected(canDeleteContainer);
  const hasRunning = selectedContainerData.some(isContainerRunning);
  const showForceDelete = canDelete && hasRunning;

  if (forceDeleteDialogOpen && !showForceDelete) {
    setForceDeleteDialogOpen(false);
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

  const askToForceDelete = () => {
    setContainersToForceDelete(selectedContainerData);
    setForceDeleteDialogOpen(true);
  };

  const deleteContainers = (targets: Container[], force: boolean) =>
    handleAction(async () => {
      const deletedIds = await ContainerActionService.bulkDeleteContainers(
        targets,
        force
      );
      setForceDeleteDialogOpen(false);
      onSelectionChange?.(
        selectedContainers.filter(id => !deletedIds.includes(id))
      );
    }, 'delete');

  const handlePrune = () =>
    handleAction(async () => {
      await ContainerActionService.pruneContainers();
      setPruneDialogOpen(false);
    }, 'prune');

  if (selectedContainers.length === 0) {
    return (
      <div className="flex items-center gap-2">
        <ContainerPruneConfirmDialog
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

      {showForceDelete && (
        <Button
          variant="outline"
          size="sm"
          onClick={askToForceDelete}
          disabled={isLoading === 'delete'}
          className="text-destructive hover:text-destructive"
        >
          <Trash2 className="mr-2 h-4 w-4" />
          {isLoading === 'delete' ? 'Deleting...' : 'Force Delete'}
        </Button>
      )}

      <ContainerForceDeleteDialog
        containers={containersToForceDelete}
        open={forceDeleteDialogOpen}
        isDeleting={isLoading === 'delete'}
        onOpenChange={setForceDeleteDialogOpen}
        onConfirm={() => deleteContainers(containersToForceDelete, true)}
      />

      {canDelete && !showForceDelete && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => deleteContainers(selectedContainerData, false)}
          disabled={isLoading === 'delete'}
          className="text-destructive hover:text-destructive"
        >
          <Trash2 className="mr-2 h-4 w-4" />
          {isLoading === 'delete' ? 'Deleting...' : 'Delete'}
        </Button>
      )}
    </div>
  );
}
