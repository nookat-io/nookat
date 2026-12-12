import { FormEvent, ReactNode, useId, useState } from 'react';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { DeletionList, DeletionListItem } from './deletion-list';

export interface KeptItems {
  heading?: string;
  label: string;
  items: DeletionListItem[];
}

interface DestructiveConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  consequence: ReactNode;
  items: DeletionListItem[];
  itemsLabel: string;
  emptyMessage?: string;
  kept?: KeptItems;
  confirmPhrase?: string;
  confirmText: string;
  pendingText: string;
  isPending: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  children?: ReactNode;
}

export function DestructiveConfirmDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  ...content
}: DestructiveConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DestructiveConfirmContent
          {...content}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type DestructiveConfirmContentProps = Omit<
  DestructiveConfirmDialogProps,
  'open' | 'onOpenChange' | 'onCloseAutoFocus'
> & { onCancel: () => void };

function DestructiveConfirmContent({
  title,
  consequence,
  items,
  itemsLabel,
  emptyMessage,
  kept,
  confirmPhrase,
  confirmText,
  pendingText,
  isPending,
  onConfirm,
  onCancel,
  children,
}: DestructiveConfirmContentProps) {
  const [typedPhrase, setTypedPhrase] = useState('');
  const phraseInputId = useId();
  const phraseMatches =
    confirmPhrase === undefined || typedPhrase.trim() === confirmPhrase;
  const canConfirm = items.length > 0 && phraseMatches && !isPending;

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    if (canConfirm) {
      onConfirm();
    }
  };

  return (
    <form onSubmit={confirm} className="grid min-w-0 grid-cols-1 gap-4">
      <DialogHeader>
        <DialogTitle className="pr-6">{title}</DialogTitle>
        <DialogDescription className="pt-2 leading-relaxed">
          {consequence}
        </DialogDescription>
      </DialogHeader>
      {children}
      {items.length > 0 && <DeletionList label={itemsLabel} items={items} />}
      {items.length === 0 && emptyMessage && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">{emptyMessage}</p>
      )}
      {kept && kept.items.length > 0 && (
        <div className="space-y-2">
          {kept.heading && (
            <p className="text-sm font-medium">{kept.heading}</p>
          )}
          <DeletionList label={kept.label} items={kept.items} />
        </div>
      )}
      {confirmPhrase !== undefined && items.length > 0 && (
        <div className="space-y-2">
          <Label
            htmlFor={phraseInputId}
            className="block font-normal leading-normal"
          >
            Type{' '}
            <span className="rounded-sm bg-muted box-decoration-clone px-1 font-mono font-medium break-all">
              {confirmPhrase}
            </span>{' '}
            to confirm
          </Label>
          <Input
            id={phraseInputId}
            value={typedPhrase}
            onChange={event => setTypedPhrase(event.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={isPending}
          />
        </div>
      )}
      <DialogFooter className="pt-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" disabled={!canConfirm}>
          {isPending ? pendingText : confirmText}
        </Button>
      </DialogFooter>
    </form>
  );
}
