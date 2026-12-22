import { useState } from 'react';
import { BrushCleaning } from 'lucide-react';
import { Button } from '../ui/button';
import { PullImage } from './pull/pull-image-modal';
import { Image, ImagePruneScope, PruneResult } from './image-types';
import { ImageActionService } from './image-actions-service';
import { PruneDialog } from './dialogs/PruneDialog';
import { PruneResultsDialog } from './dialogs/PruneResultsDialog';
import { DeleteSelectedButton } from '../common/delete-selected-button';

interface ImageActionsProps {
  selectedImages: string[];
  images: Image[];
  onImagesDeleted?: (imageIds: string[]) => void;
  onSelectionChange?: (selected: string[]) => void;
}

export function ImageActions({
  selectedImages,
  images,
  onImagesDeleted,
  onSelectionChange,
}: ImageActionsProps) {
  const [isPruning, setIsPruning] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pruneDialogOpen, setPruneDialogOpen] = useState(false);
  const [resultsDialogOpen, setResultsDialogOpen] = useState(false);
  const [pruneResult, setPruneResult] = useState<PruneResult | null>(null);

  const handlePrune = async (scope: ImagePruneScope) => {
    setIsPruning(true);
    const result = await ImageActionService.pruneImages(scope);
    setIsPruning(false);
    setPruneDialogOpen(false);
    if (result) {
      setPruneResult(result);
      setResultsDialogOpen(true);
    }
  };

  const handleDeleteSelected = async () => {
    setIsDeleting(true);
    try {
      const deletedIds = await ImageActionService.deleteImages(selectedImages);
      onImagesDeleted?.(deletedIds);
      onSelectionChange?.(
        selectedImages.filter(imageId => !deletedIds.includes(imageId))
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <PullImage />

      <Button
        variant="outline"
        size="sm"
        onClick={() => setPruneDialogOpen(true)}
        disabled={isPruning}
      >
        <BrushCleaning className="mr-2 h-4 w-4" />
        {isPruning ? 'Pruning...' : 'Prune Unused'}
      </Button>
      <PruneDialog
        open={pruneDialogOpen}
        isPruning={isPruning}
        images={images}
        onOpenChange={setPruneDialogOpen}
        onConfirm={handlePrune}
      />

      {selectedImages.length > 0 && (
        <DeleteSelectedButton
          isDeleting={isDeleting}
          onClick={handleDeleteSelected}
        />
      )}

      <PruneResultsDialog
        open={resultsDialogOpen}
        result={pruneResult}
        onOpenChange={setResultsDialogOpen}
      />
    </div>
  );
}
