import { ReactNode, useState } from 'react';
import { Label } from '../../ui/label';
import { RadioGroup, RadioGroupItem } from '../../ui/radio-group';
import { DestructiveConfirmDialog } from '../../common/destructive-confirm-dialog';
import { Command } from '../../common/list-empty-state';
import { Image, ImagePruneScope } from '../image-types';
import { countImages, imageName, imagesToPrune } from '../image-prune';
import { formatBytes } from '../../../utils/format';

interface PruneDialogProps {
  open: boolean;
  isPruning: boolean;
  images: Image[];
  onOpenChange: (open: boolean) => void;
  onConfirm: (scope: ImagePruneScope) => void;
}

interface ScopeOption {
  scope: ImagePruneScope;
  label: string;
  description: ReactNode;
  nothingToRemove: string;
}

const SCOPE_OPTIONS: ScopeOption[] = [
  {
    scope: 'all_unused',
    label: 'All unused images',
    description: (
      <>
        Every image that no container uses, tagged or not, like{' '}
        <Command>docker image prune -a</Command>.
      </>
    ),
    nothingToRemove: 'No unused images to remove.',
  },
  {
    scope: 'dangling',
    label: 'Dangling images only',
    description: (
      <>
        Only images without a tag, like <Command>docker image prune</Command>.
      </>
    ),
    nothingToRemove: 'No dangling images to remove.',
  },
];

const confirmTextFor = (count: number) => {
  if (count === 0) {
    return 'Nothing to Remove';
  }
  return `Remove ${count} Image${count === 1 ? '' : 's'}`;
};

export function PruneDialog({
  open,
  isPruning,
  images,
  onOpenChange,
  onConfirm,
}: PruneDialogProps) {
  const [scope, setScope] = useState<ImagePruneScope>('all_unused');
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setScope('all_unused');
    }
  }

  const chosenOption =
    SCOPE_OPTIONS.find(option => option.scope === scope) ?? SCOPE_OPTIONS[0];
  const chosenImages = imagesToPrune(images, scope);

  return (
    <DestructiveConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Prune unused images?"
      consequence="Tagged images you pulled can be pulled again, but images built on this machine have to be built again. This cannot be undone."
      itemsLabel="Images to remove"
      items={chosenImages.map(image => ({
        id: image.id,
        name: imageName(image),
        note: formatBytes(image.size),
      }))}
      emptyMessage={chosenOption.nothingToRemove}
      confirmText={confirmTextFor(countImages(chosenImages))}
      pendingText="Pruning..."
      isPending={isPruning}
      onConfirm={() => onConfirm(scope)}
    >
      <div className="space-y-3">
        <p id="prune-scope-label" className="text-sm font-medium">
          Remove
        </p>
        <RadioGroup
          aria-labelledby="prune-scope-label"
          value={scope}
          onValueChange={value => setScope(value as ImagePruneScope)}
          disabled={isPruning}
        >
          {SCOPE_OPTIONS.map(option => (
            <div key={option.scope} className="flex items-start gap-2">
              <RadioGroupItem
                id={`prune-scope-${option.scope}`}
                value={option.scope}
                aria-describedby={`prune-scope-${option.scope}-description`}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor={`prune-scope-${option.scope}`}>
                  {`${option.label} (${countImages(imagesToPrune(images, option.scope))})`}
                </Label>
                <p
                  id={`prune-scope-${option.scope}-description`}
                  className="text-xs text-muted-foreground"
                >
                  {option.description}
                </p>
              </div>
            </div>
          ))}
        </RadioGroup>
      </div>
    </DestructiveConfirmDialog>
  );
}
