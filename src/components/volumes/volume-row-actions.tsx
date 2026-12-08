import { useState } from 'react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { useReturnFocus } from '../../hooks/use-return-focus';
import { VolumeActionService } from './volume-actions-service';
import { VolumeDeleteDialog } from './volume-delete-dialog';

export function VolumeRowActions({ name }: { name: string }) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [setMenuTrigger, returnFocusToMenu] =
    useReturnFocus<HTMLButtonElement>();

  const deleteVolume = async () => {
    setIsDeleting(true);
    try {
      await VolumeActionService.removeVolume(name);
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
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
            aria-label="Volume actions"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            className="text-destructive"
            onClick={() => setDeleteDialogOpen(true)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <VolumeDeleteDialog
        names={[name]}
        open={deleteDialogOpen}
        isDeleting={isDeleting}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={deleteVolume}
        onCloseAutoFocus={returnFocusToMenu}
      />
    </>
  );
}
