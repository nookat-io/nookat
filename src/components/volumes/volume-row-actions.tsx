import { useState } from 'react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { useReturnFocus } from '../../hooks/use-return-focus';
import { VolumeActionService } from './volume-actions-service';
import { VolumeDeleteDialog } from './volume-delete-dialog';
import { Volume } from './volume-types';

interface VolumeRowActionsProps {
  volume: Volume;
  size?: number;
  users: string[];
}

const usedByLabel = (users: string[]) => {
  if (users.length === 0) {
    return 'Used by a container';
  }
  return users.length === 1
    ? 'Used by 1 container'
    : `Used by ${users.length} containers`;
};

export function VolumeRowActions({
  volume,
  size,
  users,
}: VolumeRowActionsProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [setMenuTrigger, returnFocusToMenu] =
    useReturnFocus<HTMLButtonElement>();

  const deleteVolume = async () => {
    setIsDeleting(true);
    try {
      await VolumeActionService.removeVolume(volume.name);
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
            variant="destructive"
            disabled={volume.in_use}
            onClick={() => setDeleteDialogOpen(true)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </DropdownMenuItem>
          {volume.in_use && (
            <DropdownMenuLabel
              inset
              className="pt-0 text-xs font-normal text-muted-foreground"
            >
              {usedByLabel(users)}
            </DropdownMenuLabel>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <VolumeDeleteDialog
        volumes={[volume]}
        sizes={size === undefined ? {} : { [volume.name]: size }}
        users={{ [volume.name]: users }}
        open={deleteDialogOpen}
        isDeleting={isDeleting}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={deleteVolume}
        onCloseAutoFocus={returnFocusToMenu}
      />
    </>
  );
}
