import { Button } from '../ui/button';
import { MoreHorizontal, Play, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ContainerActionService } from './container-actions-service';
import { Container } from './container-types';
import {
  canDeleteContainer,
  canStartContainer,
  canStopContainer,
  needsForceToDelete,
} from './container-utils';
import { ContainerForceDeleteDialog } from './dialogs/ContainerForceDeleteDialog';
import { useReturnFocus } from '../../hooks/use-return-focus';

interface ContainerGroupActionsProps {
  containers: Container[];
}

export function ContainerGroupActions({
  containers,
}: ContainerGroupActionsProps) {
  const [forceDeleteDialogOpen, setForceDeleteDialogOpen] = useState(false);
  const [isForceDeleting, setIsForceDeleting] = useState(false);
  const [setMenuTrigger, returnFocusToMenu] =
    useReturnFocus<HTMLButtonElement>();

  const canStart = containers.some(canStartContainer);
  const canStop = containers.some(canStopContainer);
  const deletable = containers.filter(canDeleteContainer);
  const needsForce = deletable.some(needsForceToDelete);

  const handleDelete = () => {
    if (needsForce) {
      setForceDeleteDialogOpen(true);
    } else {
      ContainerActionService.bulkDeleteContainers(containers, false);
    }
  };

  const handleForceDelete = async () => {
    setIsForceDeleting(true);
    try {
      await ContainerActionService.bulkDeleteContainers(containers, true);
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
            aria-label="Group actions"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canStart && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.bulkStartContainers(containers)
              }
            >
              <Play className="mr-2 h-4 w-4" />
              Start
            </DropdownMenuItem>
          )}

          {canStop && (
            <DropdownMenuItem
              onClick={() =>
                ContainerActionService.bulkStopContainers(containers)
              }
            >
              <Square className="mr-2 h-4 w-4" />
              Stop
            </DropdownMenuItem>
          )}

          {deletable.length > 0 && (
            <DropdownMenuItem variant="destructive" onClick={handleDelete}>
              <Trash2 className="mr-2 h-4 w-4" />
              {needsForce ? 'Force Delete' : 'Delete'}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ContainerForceDeleteDialog
        containers={deletable}
        open={forceDeleteDialogOpen}
        isDeleting={isForceDeleting}
        onOpenChange={setForceDeleteDialogOpen}
        onConfirm={handleForceDelete}
        onCloseAutoFocus={returnFocusToMenu}
      />
    </>
  );
}
