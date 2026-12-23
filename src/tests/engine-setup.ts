import { act } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { BinaryInstallPlan } from '../components/settings/engine-settings/types';
import { EngineSetup } from '../types/engine-setup';

export const ENGINE_PROGRAMS_PLAN: BinaryInstallPlan = {
  install_dir: '/Users/me/.nookat/engine',
  bin_dir: '/Users/me/.nookat/engine/bin',
  components: [
    { name: 'Colima', version: '0.10.3' },
    { name: 'Lima', version: '2.2.1' },
    { name: 'Docker CLI', version: '29.10.0' },
    { name: 'Docker Compose', version: '5.8.1' },
    { name: 'Docker Buildx', version: '0.39.1' },
  ],
  download_bytes: 161_234_729,
  installed_bytes: 400_000_000,
};

export const engineSetup = (
  overrides: Partial<EngineSetup> = {}
): EngineSetup => ({
  status: 'Running',
  step: 'DownloadPrograms',
  download: null,
  error: null,
  logs: [],
  ...overrides,
});

export const announceSetup = (overrides: Partial<EngineSetup>) =>
  act(() => emit('engine-setup-update', engineSetup(overrides)));

export function later<T>() {
  let answer: (value: T) => void = () => {};
  let refuse: (reason: string) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
}
