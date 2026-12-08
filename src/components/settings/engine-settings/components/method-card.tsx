import { LucideIcon } from 'lucide-react';
import { Callout } from '../../../ui/callout';
import { cn } from '../../../../lib/utils';

interface MethodCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  details: string;
  isSelected: boolean;
  isDisabled?: boolean;
  isChecking?: boolean;
  warning?: string;
  onClick: () => void;
}

export const MethodCard = ({
  icon: Icon,
  title,
  description,
  details,
  isSelected,
  isDisabled = false,
  isChecking = false,
  warning,
  onClick,
}: MethodCardProps) => {
  const getCardStyles = () => {
    if (isDisabled) {
      return 'border-border bg-muted opacity-60 cursor-not-allowed';
    }

    if (isSelected) {
      return 'border-primary bg-primary/5 cursor-pointer';
    }

    return 'border-border hover:border-muted-foreground/40 cursor-pointer';
  };

  return (
    <div
      className={`p-4 border-2 rounded-lg transition-colors ${getCardStyles()}`}
      onClick={!isDisabled ? onClick : undefined}
    >
      <div className="flex items-center gap-3">
        <Icon
          className={cn(
            'h-5 w-5',
            isSelected ? 'text-primary' : 'text-muted-foreground'
          )}
        />
        <div>
          <div className="font-medium">{title}</div>
          <div className="text-sm text-muted-foreground">{description}</div>
        </div>
      </div>

      <div className="mt-2 text-xs text-muted-foreground">{details}</div>

      {isChecking && (
        <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-3 w-3 animate-spin rounded-full border border-muted-foreground border-t-transparent" />
          Checking availability...
        </div>
      )}

      {warning && (
        <div className="mt-3">
          <Callout tone="warning" title="Not available" className="text-xs">
            {warning}
          </Callout>
        </div>
      )}
    </div>
  );
};
