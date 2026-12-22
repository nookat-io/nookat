import { Button } from '../ui/button';
import { MoreHorizontal, Play, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ContainerActionService } from './container-actions-service';
import { Container } from './container-types';
import {
  asksBeforeDeleting,
  canDeleteContainer,
  canStartContainer,
  canStopContainer,
  needsForceToDelete,
} from './container-utils';
import { ContainerDeleteDialog } from './container-delete-dialog';
import { useReturnFocus } from '../../hooks/use-return-focus';

interface ContainerGroupActionsProps {
  containers: Container[];
}

export function ContainerGroupActions({
  containers,
}: ContainerGroupActionsProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [setMenuTrigger, returnFocusToMenu] =
    useReturnFocus<HTMLButtonElement>();

  const canStart = containers.some(canStartContainer);
  const canStop = containers.some(canStopContainer);
  const deletable = containers.filter(canDeleteContainer);
  const needsForce = deletable.some(needsForceToDelete);

  if (deleteDialogOpen && deletable.length === 0) {
    setDeleteDialogOpen(false);
  }

  const deleteContainers = async () => {
    setIsDeleting(true);
    try {
      await ContainerActionService.bulkDeleteContainers(containers, needsForce);
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
    }
  };

  const handleDelete = () => {
    if (asksBeforeDeleting(deletable)) {
      setDeleteDialogOpen(true);
    } else {
      deleteContainers();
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
            <>
              {(canStart || canStop) && <DropdownMenuSeparator />}
              <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                <Trash2 className="mr-2 h-4 w-4" />
                {needsForce ? 'Force Delete' : 'Delete'}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ContainerDeleteDialog
        containers={deletable}
        open={deleteDialogOpen}
        isDeleting={isDeleting}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={deleteContainers}
        onCloseAutoFocus={returnFocusToMenu}
      />
    </>
  );
}
