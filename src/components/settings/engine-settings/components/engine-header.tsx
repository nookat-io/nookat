import { ReactNode } from 'react';
import { StatusBadge, StatusTone } from '../../../ui/status-badge';

export interface EngineHeaderStatus {
  tone: StatusTone;
  label: string;
}

interface EngineHeaderProps {
  name: string;
  status: EngineHeaderStatus;
  description: ReactNode;
  actions?: ReactNode;
}

export function EngineHeader({
  name,
  status,
  description,
  actions,
}: EngineHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-lg border bg-card p-4">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-heading font-semibold">{name}</h2>
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        </div>
        {description}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
