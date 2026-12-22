import { useState } from 'react';
import { Button } from '../ui/button';
import {
  Play,
  Square,
  RotateCcw,
  Trash2,
  Terminal,
  MoreHorizontal,
  ExternalLink,
  Pause,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Container } from './container-types';
import { ContainerActionService } from './container-actions-service';
import {
  canDeleteContainer,
  canOpenContainerTerminal,
  canPauseContainer,
  canRestartContainer,
  canResumeContainer,
  canStartContainer,
  canStopContainer,
  needsForceToDelete,
} from './container-utils';
import { ContainerDeleteDialog } from './container-delete-dialog';
import { useReturnFocus } from '../../hooks/use-return-focus';

interface ContainerRowActionsProps {
  container: Container;
  onOpenLogs: (container: Container) => void;
}

export function ContainerRowActions({
  container,
  onOpenLogs,
}: ContainerRowActionsProps) {
  const [openingTerminal, setOpeningTerminal] = useState(false);
  const [forceDeleteDialogOpen, setForceDeleteDialogOpen] = useState(false);
  const [isForceDeleting, setIsForceDeleting] = useState(false);
  const [setMenuTrigger, returnFocusToMenu] =
    useReturnFocus<HTMLButtonElement>();
  const needsForce = needsForceToDelete(container);

  const handleOpenTerminal = async () => {
    setOpeningTerminal(true);
    try {
      await ContainerActionService.openTerminal(container.id);
    } finally {
      setOpeningTerminal(false);
    }
  };

  const handleDelete = () => {
    if (needsForce) {
      setForceDeleteDialogOpen(true);
    } else {
      ContainerActionService.deleteContainer(container.id, false);
    }
  };

  const handleForceDelete = async () => {
    setIsForceDeleting(true);
    try {
      await ContainerActionService.deleteContainer(container.id, true);
    } finally {
      setIsForceDeleting(false);
      setForceDeleteDialogOpen(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={setMenuTrigger}
            variant="ghost"
            size="sm"
            aria-label="Container actions"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canStartContainer(container) && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.startContainer(container.id)
              }
            >
              <Play className="mr-2 h-4 w-4" />
              Start
            </DropdownMenuItem>
          )}

          {canStopContainer(container) && (
            <DropdownMenuItem
              onClick={() => ContainerActionService.stopContainer(container.id)}
            >
              <Square className="mr-2 h-4 w-4" />
              Stop
            </DropdownMenuItem>
          )}

          {canPauseContainer(container) && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.pauseContainer(container.id)
              }
            >
              <Pause className="mr-2 h-4 w-4" />
              Pause
            </DropdownMenuItem>
          )}

          {canResumeContainer(container) && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.resumeContainer(container.id)
              }
            >
              <Play className="mr-2 h-4 w-4" />
              Resume
            </DropdownMenuItem>
          )}

          {canRestartContainer(container) && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.restartContainer(container.id)
              }
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Restart
            </DropdownMenuItem>
          )}

          {canOpenContainerTerminal(container) && (
            <DropdownMenuItem
              onClick={handleOpenTerminal}
              disabled={openingTerminal}
            >
              <Terminal className="mr-2 h-4 w-4" />
              {openingTerminal ? 'Opening...' : 'Terminal'}
            </DropdownMenuItem>
          )}

          <DropdownMenuItem onClick={() => onOpenLogs(container)}>
            <ExternalLink className="mr-2 h-4 w-4" />
            Logs
          </DropdownMenuItem>

          {canDeleteContainer(container) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                <Trash2 className="mr-2 h-4 w-4" />
                {needsForce ? 'Force Delete' : 'Delete'}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ContainerDeleteDialog
        containers={[container]}
        open={forceDeleteDialogOpen}
        isDeleting={isForceDeleting}
        onOpenChange={setForceDeleteDialogOpen}
        onConfirm={handleForceDelete}
        onCloseAutoFocus={returnFocusToMenu}
      />
    </>
  );
}
