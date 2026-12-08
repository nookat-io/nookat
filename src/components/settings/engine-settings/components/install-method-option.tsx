import { Loader2, TriangleAlert } from 'lucide-react';
import { RadioGroupItem } from '../../../ui/radio-group';
import { cn } from '../../../../lib/utils';
import { InstallationMethod } from '../types';

interface InstallMethodOptionProps {
  value: InstallationMethod;
  title: string;
  description: string;
  details: string;
  isSelected: boolean;
  isDisabled?: boolean;
  isChecking?: boolean;
  warning?: string;
}

export function InstallMethodOption({
  value,
  title,
  description,
  details,
  isSelected,
  isDisabled = false,
  isChecking = false,
  warning,
}: InstallMethodOptionProps) {
  const id = `install-method-${value}`;
  const titleId = `${id}-title`;
  const detailsId = `${id}-details`;

  return (
    <label
      htmlFor={id}
      className={cn(
        'flex gap-3 rounded-lg border bg-card p-4 transition-colors',
        isDisabled
          ? 'cursor-not-allowed'
          : 'cursor-pointer hover:border-muted-foreground/40',
        isSelected && 'border-primary bg-primary/5 hover:border-primary'
      )}
    >
      <RadioGroupItem
        id={id}
        value={value}
        disabled={isDisabled}
        aria-labelledby={titleId}
        aria-describedby={detailsId}
        className="mt-0.5"
      />
      <div className="min-w-0 space-y-1">
        <div
          id={titleId}
          className={cn(
            'text-sm font-medium',
            isDisabled && 'text-muted-foreground'
          )}
        >
          {title}
        </div>
        <div id={detailsId} className="space-y-1">
          <p className="text-sm text-muted-foreground">{description}</p>
          <p className="text-xs text-muted-foreground">{details}</p>
          {isChecking && (
            <p className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Checking availability...
            </p>
          )}
          {warning && (
            <p className="flex gap-1.5 pt-1 text-sm text-warning">
              <TriangleAlert
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              {warning}
            </p>
          )}
        </div>
      </div>
    </label>
  );
}
