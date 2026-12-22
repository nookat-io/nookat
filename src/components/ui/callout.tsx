import { ReactNode } from 'react';
import {
  CircleAlert,
  CircleCheck,
  Info,
  LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export type CalloutTone = 'info' | 'success' | 'warning' | 'danger';

const SURFACES: Record<CalloutTone, string> = {
  info: 'border-info-border bg-info-subtle',
  success: 'border-success-border bg-success-subtle',
  warning: 'border-warning-border bg-warning-subtle',
  danger: 'border-danger-border bg-danger-subtle',
};

const ACCENTS: Record<CalloutTone, string> = {
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

const TONE_LABELS: Record<CalloutTone, string> = {
  info: 'Note',
  success: 'Success',
  warning: 'Warning',
  danger: 'Error',
};

const TONE_ICONS: Record<CalloutTone, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

interface CalloutProps {
  tone: CalloutTone;
  title?: ReactNode;
  icon?: LucideIcon;
  className?: string;
  children?: ReactNode;
}

export function Callout({
  tone,
  title,
  icon,
  className,
  children,
}: CalloutProps) {
  const Icon = icon ?? TONE_ICONS[tone];

  return (
    <div
      data-tone={tone}
      className={cn(
        'relative flex items-start gap-3 rounded-md border p-3 text-sm leading-relaxed text-foreground',
        SURFACES[tone],
        className
      )}
    >
      <Icon
        className={cn('mt-[0.1875rem] size-4 shrink-0', ACCENTS[tone])}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <span className="sr-only">{TONE_LABELS[tone]}: </span>
        {title && <p className={cn('font-medium', ACCENTS[tone])}>{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}
