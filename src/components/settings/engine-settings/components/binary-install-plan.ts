import { BinaryInstallPlan } from '../types';

const BYTES_PER_MB = 1_000_000;

export function componentList(plan: BinaryInstallPlan): string {
  const names = plan.components.map(
    component => `${component.name} ${component.version}`
  );
  const last = names.pop();
  return names.length > 0 ? `${names.join(', ')} and ${last}` : (last ?? '');
}

export function megabytes(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_MB);
}

export function preciseMegabytes(bytes: number): string {
  return (bytes / BYTES_PER_MB).toFixed(1);
}
