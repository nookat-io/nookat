import { ReactNode, useId } from 'react';
import { Label } from '../ui/label';
import { cn } from '../../lib/utils';
import { settingDescriptionId } from './setting-description-id';

interface SettingsSectionProps {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SettingsSection({
  title,
  description,
  children,
  className,
}: SettingsSectionProps) {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn('space-y-3', className)}>
      <div className="space-y-1">
        <h2 id={titleId} className="text-heading font-semibold">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

export function SettingsGroup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('divide-y rounded-lg border bg-card', className)}>
      {children}
    </div>
  );
}

interface SettingsRowProps {
  label: ReactNode;
  description?: ReactNode;
  controlId?: string;
  children?: ReactNode;
}

export function SettingsRow({
  label,
  description,
  controlId,
  children,
}: SettingsRowProps) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        {controlId ? (
          <Label htmlFor={controlId}>{label}</Label>
        ) : (
          <p className="text-sm font-medium">{label}</p>
        )}
        {description && (
          <div
            id={controlId && settingDescriptionId(controlId)}
            className="text-sm text-muted-foreground"
          >
            {description}
          </div>
        )}
      </div>
      {children && (
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      )}
    </div>
  );
}
