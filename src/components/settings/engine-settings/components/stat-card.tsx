import { cn } from '../../../../lib/utils';
import { StatusBadge, StatusTone } from '../../../ui/status-badge';

interface StatCardProps {
  value: string | number;
  label: string;
  tone?: StatusTone;
  className?: string;
}

export const StatCard = ({ value, label, tone, className }: StatCardProps) => {
  return (
    <div
      className={cn(
        'flex flex-col-reverse rounded-lg bg-muted p-4 text-center',
        className
      )}
    >
      <dt className="flex justify-center text-sm text-muted-foreground">
        {tone ? (
          <StatusBadge tone={tone} className="text-muted-foreground">
            {label}
          </StatusBadge>
        ) : (
          label
        )}
      </dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
};
