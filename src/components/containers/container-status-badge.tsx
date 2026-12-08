import { StatusBadge } from '../ui/status-badge';
import { containerStatus } from './container-status';
import { ContainerState } from './container-types';

export function ContainerStatusBadge({ state }: { state: ContainerState }) {
  const { tone, label } = containerStatus(state);
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
