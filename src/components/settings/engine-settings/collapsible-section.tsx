import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { cn } from '../../../lib/utils';
import { CollapsibleSectionProps } from './types';

export const CollapsibleSection = ({
  title,
  children,
  isOpen,
  onToggle,
}: CollapsibleSectionProps) => {
  const contentId = useId();

  return (
    <section className="space-y-3">
      <h2 className="text-heading font-semibold">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={onToggle}
          className="-mx-2 flex items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent"
        >
          <ChevronRight
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform',
              isOpen && 'rotate-90'
            )}
            aria-hidden="true"
          />
          {title}
        </button>
      </h2>
      {isOpen && (
        <div id={contentId} className="space-y-8">
          {children}
        </div>
      )}
    </section>
  );
};
