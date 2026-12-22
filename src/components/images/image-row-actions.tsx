import { MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface ImageRowActionsProps {
  isDeleting: boolean;
  removesOnlyTag: boolean;
  inUse: boolean;
  onDelete: () => void;
}

export function ImageRowActions({
  isDeleting,
  removesOnlyTag,
  inUse,
  onDelete,
}: ImageRowActionsProps) {
  const blockedByContainer = inUse && !removesOnlyTag;
  const label = removesOnlyTag ? 'Remove Tag' : 'Delete';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Image actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          variant="destructive"
          onClick={onDelete}
          disabled={isDeleting || blockedByContainer}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          {isDeleting ? 'Deleting...' : label}
        </DropdownMenuItem>
        {blockedByContainer && (
          <DropdownMenuLabel
            inset
            className="pt-0 text-xs font-normal text-muted-foreground"
          >
            Used by a container
          </DropdownMenuLabel>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
