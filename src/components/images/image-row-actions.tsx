import { useRef } from 'react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface ImageRowActionsProps {
  isDeleting: boolean;
  onDelete: (menuTrigger: HTMLButtonElement | null) => void;
}

export function ImageRowActions({
  isDeleting,
  onDelete,
}: ImageRowActionsProps) {
  const menuTrigger = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={menuTrigger}
          variant="ghost"
          size="sm"
          aria-label="Image actions"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          className="text-destructive"
          onClick={() => onDelete(menuTrigger.current)}
          disabled={isDeleting}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          {isDeleting ? 'Deleting...' : 'Delete'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
