import { Trash2 } from 'lucide-react';
import { Button } from '../ui/button';

interface DeleteSelectedButtonProps {
  label?: string;
  isDeleting: boolean;
  onClick: () => void;
}

export function DeleteSelectedButton({
  label = 'Delete',
  isDeleting,
  onClick,
}: DeleteSelectedButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={isDeleting}
      className="text-danger hover:text-danger"
    >
      <Trash2 className="mr-2 h-4 w-4" />
      {isDeleting ? 'Deleting...' : label}
    </Button>
  );
}
