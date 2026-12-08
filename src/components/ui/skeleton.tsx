import { cn } from '../../lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-md bg-foreground/8 motion-safe:animate-pulse dark:bg-muted',
        className
      )}
    />
  );
}
