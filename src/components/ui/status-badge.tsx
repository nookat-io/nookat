import { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export type StatusTone =
  'running' | 'paused' | 'stopped' | 'error' | 'transitioning';

const DOT_COLOURS: Record<StatusTone, string> = {
  running: 'bg-status-running',
  paused: 'bg-status-paused',
  stopped: 'bg-status-stopped',
  error: 'bg-status-error',
  transitioning: 'bg-status-transitioning',
};

interface StatusBadgeProps {
  tone: StatusTone;
  mixedWith?: StatusTone;
  title?: string;
  className?: string;
  children: ReactNode;
}

export function StatusBadge({
  tone,
  mixedWith,
  title,
  className,
  children,
}: StatusBadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-1.5 text-sm whitespace-nowrap text-foreground',
        className
      )}
    >
      <span
        aria-hidden="true"
        data-tone={tone}
        data-mixed-with={mixedWith}
        className="flex shrink-0 gap-0.5"
      >
        <span className={cn('size-2 rounded-full', DOT_COLOURS[tone])} />
        {mixedWith && (
          <span className={cn('size-2 rounded-full', DOT_COLOURS[mixedWith])} />
        )}
      </span>
      <span className="truncate">{children}</span>
    </span>
  );
}
