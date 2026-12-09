import { StatusTone } from '../ui/status-badge';
import { Container, ContainerState } from './container-types';

export interface ContainerStatus {
  tone: StatusTone;
  label: string;
}

export interface GroupStatus extends ContainerStatus {
  mixedWith?: StatusTone;
  breakdown: string;
}

const STATUSES: Record<ContainerState, ContainerStatus> = {
  [ContainerState.Running]: { tone: 'running', label: 'Running' },
  [ContainerState.Paused]: { tone: 'paused', label: 'Paused' },
  [ContainerState.Restarting]: { tone: 'transitioning', label: 'Restarting' },
  [ContainerState.Stopping]: { tone: 'transitioning', label: 'Stopping' },
  [ContainerState.Removing]: { tone: 'transitioning', label: 'Removing' },
  [ContainerState.Created]: { tone: 'stopped', label: 'Created' },
  [ContainerState.Exited]: { tone: 'stopped', label: 'Exited' },
  [ContainerState.Dead]: { tone: 'error', label: 'Dead' },
  [ContainerState.Empty]: { tone: 'stopped', label: 'Unknown' },
};

const SEVERITY: StatusTone[] = [
  'error',
  'paused',
  'transitioning',
  'stopped',
  'running',
];

export function containerStatus(state?: ContainerState): ContainerStatus {
  return (
    STATUSES[state ?? ContainerState.Empty] ?? STATUSES[ContainerState.Empty]
  );
}

const mostSevere = (tones: StatusTone[]) =>
  SEVERITY.find(tone => tones.includes(tone));

export const describeStates = (containers: Container[]) =>
  describeBreakdown(
    containers.map(container => containerStatus(container.state))
  );

function describeBreakdown(statuses: ContainerStatus[]) {
  const counts = new Map<string, number>();
  for (const { label } of statuses) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => `${count} ${label.toLowerCase()}`)
    .join(', ');
}

export function groupStatus(containers: Container[]): GroupStatus {
  const statuses = containers.map(container =>
    containerStatus(container.state)
  );
  const breakdown = describeBreakdown(statuses);
  const labels = new Set(statuses.map(status => status.label));

  if (labels.size === 1) {
    return { ...statuses[0], breakdown };
  }

  const running = statuses.filter(status => status.tone === 'running').length;
  const others = statuses
    .map(status => status.tone)
    .filter(tone => tone !== 'running');
  const tone: StatusTone = running > 0 ? 'running' : mostSevere(others)!;
  const mixedWith = mostSevere(others.filter(other => other !== tone));

  return {
    tone,
    mixedWith,
    label: `${running}/${containers.length} running`,
    breakdown,
  };
}
