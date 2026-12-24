import { act, renderHook, waitFor } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineChoice } from '../../../../types/config';
import type { EngineStatus } from '../../../../types/engine-status';
import {
  ColimaEngineStopProgressType,
  ColimaVm,
  ConnectedEngine,
  InstallationProgress,
} from '../types';
import { useEngineSettingsState } from './use-engine-settings-state';

const RUNNING: EngineStatus = { Running: 'Docker' };
const colimaSocket = (failure: 'Refused' | 'NothingThere'): EngineStatus => ({
  Unreachable: {
    kind: 'Endpoint',
    engine: 'Colima',
    endpoint: 'unix:///Users/me/.colima/default/docker.sock',
    failure: { kind: failure },
  },
});
const NOT_ANSWERING = colimaSocket('Refused');
const COLIMA_STOPPED = colimaSocket('NothingThere');

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const engine = vi.hoisted(() => ({ status: 'Unknown' as EngineStatus }));

vi.mock('../../../../hooks/use-engine-status', () => ({
  useEngineStatus: () => ({
    status: engine.status,
    refetch: async () => {},
    isChecking: false,
  }),
}));

beforeEach(() => {
  engine.status = RUNNING;
});

afterEach(() => {
  vi.useRealTimers();
});

const stoppedProfile = (cpus = 8): ColimaVm => ({
  profile: {
    choice: EngineChoice.DetectedEngine,
    name: 'default',
    status: 'Stopped',
    settings: {
      cpus,
      memory_gib: 8,
      disk_gib: 100,
      architecture: 'aarch64',
      vm_type: 'vz',
      rosetta: true,
      mount_inotify: false,
    },
    activates_docker_context: true,
  },
  host: {
    cpus: 12,
    memory_gib: 36,
    architecture: 'aarch64',
    supports_vz: true,
  },
  warnings: [],
  docker_context: null,
});

const runningProfile = (cpus = 8): ColimaVm => {
  const vm = stoppedProfile(cpus);
  return { ...vm, profile: { ...vm.profile, status: 'Running' } };
};

interface Backend {
  colimaSupported?: () => Promise<boolean>;
  colimaAvailable?: () => Promise<boolean>;
  colimaVm?: () => Promise<ColimaVm>;
  startEngine?: () => Promise<null>;
  restartEngine?: () => Promise<null>;
  dockerInfo?: () => Promise<unknown>;
  connectedEngine?: () => Promise<ConnectedEngine | null>;
  switchDockerContext?: () => Promise<null>;
}

function mockBackend({
  colimaSupported = async () => true,
  colimaAvailable = async () => true,
  colimaVm = async () => stoppedProfile(),
  startEngine = async () => null,
  restartEngine = async () => null,
  dockerInfo = async () => ({ server_version: '28.0.0' }),
  connectedEngine = async () => null,
  switchDockerContext = async () => null,
}: Backend = {}) {
  const calls: string[] = [];
  const startRequests: unknown[] = [];
  const restartRequests: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      calls.push(cmd);
      switch (cmd) {
        case 'is_colima_supported':
          return colimaSupported();
        case 'check_colima_availability':
          return colimaAvailable();
        case 'get_docker_info':
          return dockerInfo();
        case 'get_connected_engine':
          return connectedEngine();
        case 'use_colima_docker_context_command':
          return switchDockerContext();
        case 'get_colima_vm':
          return colimaVm();
        case 'start_colima_vm_command':
          startRequests.push(args);
          return startEngine();
        case 'stop_colima_vm_command':
          return null;
        case 'restart_colima_vm_command':
          restartRequests.push(args);
          return restartEngine();
        default:
          throw new Error(`Unexpected command ${cmd}`);
      }
    },
    { shouldMockEvents: true }
  );
  return {
    calls,
    count: (cmd: string) => calls.filter(call => call === cmd).length,
    startRequests,
    restartRequests,
  };
}

function renderEngineSettings() {
  const { result, rerender, unmount } = renderHook(() =>
    useEngineSettingsState()
  );
  return {
    state: () => result.current[0],
    actions: () => result.current[1],
    rerender,
    unmount,
  };
}

const engineLoads = (backend: ReturnType<typeof mockBackend>) => ({
  dockerInfo: backend.count('get_docker_info'),
  colimaVm: backend.count('get_colima_vm'),
});

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0));

function inOrder<T>(...answers: Array<() => Promise<T>>) {
  let next = 0;
  return () => answers[Math.min(next++, answers.length - 1)]();
}

function later<T>() {
  let answer: (value: T) => void = () => {};
  const promise = new Promise<T>(resolve => (answer = resolve));
  return { promise, answer };
}

const ORBSTACK: ConnectedEngine = {
  name: 'OrbStack',
  endpoint: 'unix:///Users/me/.orbstack/run/docker.sock',
  is_managed_colima: false,
};

const NOOKAT_COLIMA: ConnectedEngine = {
  name: 'Colima',
  endpoint: 'unix:///Users/me/.colima/default/docker.sock',
  is_managed_colima: true,
};

describe('useEngineSettingsState', () => {
  it('asks once on mount whether this build manages Colima', async () => {
    const backend = mockBackend();
    const { state } = renderEngineSettings();

    await waitFor(() => expect(state().colimaSupported).toBe(true));

    expect(state().colimaSupportError).toBeNull();
    expect(backend.count('is_colima_supported')).toBe(1);
  });

  it('checks Colima once and asks only about the engine when it opens', async () => {
    const backend = mockBackend();
    const { state } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    await act(flushPromises);

    expect(state().colimaAvailable).toBe(true);
    expect(backend.count('check_colima_availability')).toBe(1);
    expect(new Set(backend.calls)).toEqual(
      new Set([
        'is_colima_supported',
        'check_colima_availability',
        'get_docker_info',
        'get_connected_engine',
        'get_colima_vm',
      ])
    );
  });

  it('counts Colima as not installed when the check fails, and does not check again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = mockBackend({
      colimaAvailable: () => Promise.reject('which colima: exit status 1'),
    });
    const { state } = renderEngineSettings();
    await waitFor(() => expect(state().colimaAvailable).toBe(false));
    await act(flushPromises);

    expect(backend.count('check_colima_availability')).toBe(1);
    expect(backend.count('get_colima_vm')).toBe(0);
  });

  it('keeps support unknown, not unsupported, when the probe fails, so the start controls stay reachable on macOS', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      colimaSupported: async () => {
        throw new Error('probe failed');
      },
    });
    const { state } = renderEngineSettings();

    await waitFor(() =>
      expect(state().colimaSupportError).toBe('probe failed')
    );

    expect(state().colimaSupported).toBeNull();
  });

  it('clears the previous error while a retry asks again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let finishRetry!: (supported: boolean) => void;
    const answers = [
      () => Promise.reject(new Error('probe failed')),
      () => new Promise<boolean>(resolve => (finishRetry = resolve)),
    ];
    const backend = mockBackend({ colimaSupported: () => answers.shift()!() });
    const { state, actions } = renderEngineSettings();
    await waitFor(() =>
      expect(state().colimaSupportError).toBe('probe failed')
    );

    act(() => {
      actions().checkColimaSupport();
    });

    expect(state().colimaSupportError).toBeNull();
    expect(state().colimaSupported).toBeNull();
    await waitFor(() => expect(backend.count('is_colima_supported')).toBe(2));
    await act(async () => finishRetry(true));
    expect(state().colimaSupported).toBe(true);
  });

  it('reads engine info even without Colima, since the engine may be Docker Desktop or a Linux daemon', async () => {
    mockBackend({ colimaAvailable: async () => false });
    const { state } = renderEngineSettings();

    await waitFor(() =>
      expect(state().dockerInfo).toEqual({ server_version: '28.0.0' })
    );
    expect(state().colimaAvailable).toBe(false);
  });

  it('reloads the engine info when the engine stops answering and again when it is back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let engineAnswers = true;
    mockBackend({
      dockerInfo: async () => {
        if (!engineAnswers) throw new Error('Docker is not running');
        return { operating_system: 'Ubuntu 24.04.4 LTS' };
      },
    });
    const { state, rerender } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());

    engineAnswers = false;
    engine.status = 'Unknown';
    rerender();
    await waitFor(() => expect(state().dockerInfo).toBeNull());

    engineAnswers = true;
    engine.status = { Running: 'Docker' };
    rerender();
    await waitFor(() =>
      expect(state().dockerInfo).toEqual({
        operating_system: 'Ubuntu 24.04.4 LTS',
      })
    );
  });

  it('reloads the engine info when Nookat connects to another engine that is already running', async () => {
    let operatingSystem = 'Ubuntu 24.04.4 LTS';
    mockBackend({
      dockerInfo: async () => ({ operating_system: operatingSystem }),
    });
    const { state } = renderEngineSettings();
    await waitFor(() =>
      expect(state().dockerInfo).toEqual({
        operating_system: 'Ubuntu 24.04.4 LTS',
      })
    );

    operatingSystem = 'OrbStack';
    await act(() => emit('engine-connected'));

    await waitFor(() =>
      expect(state().dockerInfo).toEqual({ operating_system: 'OrbStack' })
    );
  });

  it('keeps the engine the newest refresh found when an earlier refresh answers last', async () => {
    const orbStackInfo = later<unknown>();
    const orbStack = later<ConnectedEngine | null>();
    const backend = mockBackend({
      dockerInfo: inOrder(
        () => orbStackInfo.promise,
        async () => ({ operating_system: 'Ubuntu 24.04.3 LTS' })
      ),
      connectedEngine: inOrder(
        () => orbStack.promise,
        async () => NOOKAT_COLIMA
      ),
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(backend.count('get_connected_engine')).toBe(1));

    await act(() => actions().fetchEngineDetails());
    await act(async () => {
      orbStackInfo.answer({ operating_system: 'OrbStack' });
      orbStack.answer(ORBSTACK);
      await flushPromises();
    });

    expect(state().engineConnection).toEqual({
      kind: 'connected',
      engine: NOOKAT_COLIMA,
    });
    expect(state().dockerInfo).toEqual({
      operating_system: 'Ubuntu 24.04.3 LTS',
    });
  });

  it('keeps a failed engine lookup apart from a confirmed disconnection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      connectedEngine: () =>
        Promise.reject('Failed to get Docker info: connection reset'),
    });
    const { state } = renderEngineSettings();

    await waitFor(() =>
      expect(state().engineConnection).toEqual({
        kind: 'unidentified',
        error: 'Failed to get Docker info: connection reset',
      })
    );
  });

  it('does not reload the engine info on every status poll while the engine keeps running', async () => {
    const backend = mockBackend();
    const { state, rerender } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());
    const loadsAfterMount = backend.count('get_docker_info');

    engine.status = { Running: 'Docker' };
    rerender();
    await flushPromises();

    expect(backend.count('get_docker_info')).toBe(loadsAfterMount);
  });

  it('keeps the stop message the backend reports instead of claiming a stop it did not do', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());
    const alreadyStopped: ColimaEngineStopProgressType = {
      step: 'Engine already stopped',
      message: 'Colima was not running',
      percentage: 100,
      logs: ['[INFO] Colima is not running'],
    };

    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    await act(() => emit('vm-stop-complete', alreadyStopped));

    expect(state().stopStep).toBe('complete');
    expect(state().stopProgress).toEqual(alreadyStopped);
  });

  it('reports a finished stop in a toast, since Stop Engine runs without asking', async () => {
    mockBackend();
    toast.success.mockClear();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());

    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    expect(toast.success).not.toHaveBeenCalled();
    await act(() => emit('vm-stop-complete', null));

    expect(toast.success).toHaveBeenCalledWith('Engine stopped');
  });

  it('shows each stop step the backend reports while the engine stops', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());
    const stoppingVm: ColimaEngineStopProgressType = {
      step: 'Stopping the virtual machine...',
      message: 'Shutting down the virtual machine',
      percentage: 50,
      logs: ['[INFO] colima stop'],
    };

    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    await act(() => emit('vm-stop-progress', stoppingVm));

    expect(state().stopStep).toBe('stopping-vm');
    expect(state().stopProgress).toEqual(stoppingVm);
  });

  it('reports the reason when the engine fails to stop', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());

    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    await act(() => emit('vm-stop-error', 'colima stop: exit status 1'));

    expect(state().stopStep).toBe('error');
    expect(state().error).toBe('colima stop: exit status 1');
  });

  it('remembers that the engine start failed, so the failure is titled after the start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      startEngine: () => Promise.reject('colima start: exit status 1'),
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().dockerInfo).not.toBeNull());

    await act(() => actions().handleStartEngine());

    expect(state().installationOperation).toBe('start');
    expect(state().installationStep).toBe('error');
    expect(state().error).toBe('colima start: exit status 1');
  });

  it('reads the Colima profile once Colima is available, so the form shows its real values', async () => {
    mockBackend();
    const { state } = renderEngineSettings();

    await waitFor(() => expect(state().colimaVm).toEqual(stoppedProfile()));
    expect(state().changes).toEqual({});
  });

  it('does not read a Colima profile while Colima is not installed', async () => {
    const backend = mockBackend({ colimaAvailable: async () => false });
    const { state } = renderEngineSettings();

    await waitFor(() => expect(state().colimaAvailable).toBe(false));
    await act(flushPromises);

    expect(backend.count('get_colima_vm')).toBe(0);
  });

  it('explains why the Colima profile could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      colimaVm: () => Promise.reject('colima list: exit status 1'),
    });
    const { state } = renderEngineSettings();

    await waitFor(() =>
      expect(state().colimaVmError).toBe('colima list: exit status 1')
    );
    expect(state().colimaVm).toBeNull();
  });

  describe('after a switch of the engine', () => {
    it.each<[string, () => Promise<boolean>]>([
      ['has no Colima', async () => false],
      ['cannot check Colima', () => Promise.reject('which: exit status 1')],
    ])(
      'reads no machine when the other engine %s, and drops what belonged to the old one',
      async (_, availableAfterTheSwitch) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const backend = mockBackend({
          colimaAvailable: inOrder(async () => true, availableAfterTheSwitch),
          startEngine: () => Promise.reject('colima start: exit status 1'),
        });
        const { state, actions } = renderEngineSettings();
        await waitFor(() => expect(state().colimaVm).not.toBeNull());
        act(() => actions().changeSetting('cpus', 4));
        await act(() => actions().handleStartEngine());
        expect(state().error).toBe('colima start: exit status 1');

        await act(() => actions().readColimaAgain());

        expect(state()).toMatchObject({
          colimaAvailable: false,
          colimaVm: null,
          colimaVmError: null,
          changes: {},
          error: null,
          installationStep: 'idle',
          installationProgress: { step: '', logs: [] },
        });
        expect(backend.count('get_colima_vm')).toBe(1);
        expect(backend.count('get_connected_engine')).toBe(2);
      }
    );

    it('ignores a late answer about the machine of the old engine', async () => {
      const late = later<ColimaVm>();
      const backend = mockBackend({
        colimaVm: inOrder(
          () => late.promise,
          async () => stoppedProfile(4)
        ),
      });
      const { state, actions } = renderEngineSettings();
      await waitFor(() => expect(backend.count('get_colima_vm')).toBe(1));

      await act(() => actions().readColimaAgain());
      await act(async () => late.answer(runningProfile(8)));

      expect(state().colimaVm).toEqual(stoppedProfile(4));
    });
  });

  it('begins a start and a stop with texts that fit both engines', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    await act(() => actions().handleStartEngine());
    expect(state().installationProgress).toEqual({
      step: 'Starting Engine...',
      message: 'Preparing the virtual machine',
      percentage: null,
      logs: ['[INFO] Starting the engine...'],
    });

    await act(() => actions().handleStopEngine());
    expect(state().stopProgress).toEqual({
      step: 'Stopping Engine...',
      message: 'Stopping the virtual machine',
      percentage: 0,
      logs: ['[INFO] Stopping the engine...'],
    });
  });

  it('starts the engine with only the settings the user changed', async () => {
    const backend = mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    act(() => actions().changeSetting('cpus', 4));
    act(() => actions().changeSetting('mount_inotify', true));
    await act(() => actions().handleStartEngine());

    expect(backend.startRequests).toEqual([
      { changes: { cpus: 4, mount_inotify: true } },
    ]);
  });

  it('starts an untouched profile without changes, so a tuned profile is never downgraded', async () => {
    const backend = mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    await act(() => actions().handleStartEngine());

    expect(backend.startRequests).toEqual([{ changes: {} }]);
  });

  it('forgets a change once the user sets the profile value again', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    act(() => actions().changeSetting('cpus', 4));
    act(() => actions().changeSetting('cpus', 8));

    expect(state().changes).toEqual({});
  });

  it('reads the profile again after the engine starts and drops the changes it applied', async () => {
    const answers = [stoppedProfile(8), stoppedProfile(4)];
    const backend = mockBackend({ colimaVm: async () => answers.shift()! });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    act(() => actions().changeSetting('cpus', 4));
    await act(() => actions().handleStartEngine());
    await act(flushPromises);

    vi.useFakeTimers();
    await act(() => emit('vm-startup-complete'));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();

    await waitFor(() =>
      expect(state().colimaVm?.profile.settings.cpus).toBe(4)
    );
    expect(state().changes).toEqual({});
    expect(backend.count('get_colima_vm')).toBe(2);
  });

  it('shows the engine as ready two seconds after it started, with fresh engine info', async () => {
    const backend = mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    await act(() => actions().handleStartEngine());
    await act(flushPromises);
    vi.useFakeTimers();
    await act(() => emit('vm-startup-complete'));
    const loadsWhileValidating = engineLoads(backend);

    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(state().installationStep).toBe('validating');
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(state().installationStep).toBe('complete');
    expect(state().installationProgress).toMatchObject({
      message: 'The engine is ready to use',
      percentage: 100,
    });
    expect(engineLoads(backend)).toEqual({
      dockerInfo: loadsWhileValidating.dockerInfo + 1,
      colimaVm: loadsWhileValidating.colimaVm + 1,
    });
  });

  it('restarts the engine with the settings the user changed while it ran', async () => {
    const backend = mockBackend({ colimaVm: async () => runningProfile() });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    act(() => actions().changeSetting('memory_gib', 16));
    await act(() => actions().handleRestartEngine());

    expect(backend.restartRequests).toEqual([{ changes: { memory_gib: 16 } }]);
    expect(backend.count('start_colima_vm_command')).toBe(0);
    expect(backend.count('stop_colima_vm_command')).toBe(0);
  });

  it('shows the stop and the start of a restart as one progress with both logs', async () => {
    const restart = later<null>();
    mockBackend({
      colimaVm: async () => runningProfile(),
      restartEngine: () => restart.promise,
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    act(() => {
      actions().handleRestartEngine();
    });
    await act(flushPromises);
    expect(state().installationProgress).toEqual({
      step: 'Restarting Engine...',
      message: 'Stopping the virtual machine to start it again',
      percentage: null,
      logs: ['[INFO] Restarting the engine...'],
    });
    const stopping: ColimaEngineStopProgressType = {
      step: 'Stopping VM...',
      message: 'Stopping the virtual machine',
      percentage: 40,
      logs: ['[INFO] Stopping the virtual machine'],
    };
    await act(() => emit('vm-stop-progress', stopping));

    expect(state().installationOperation).toBe('restart');
    expect(state().installationStep).toBe('restarting');
    expect(state().installationProgress).toEqual({
      ...stopping,
      percentage: null,
    });

    const starting: InstallationProgress = {
      step: 'Starting VM...',
      message: 'Starting the virtual machine. This can take a few minutes.',
      percentage: null,
      logs: ['Running: colima start default'],
    };
    await act(() => emit('vm-startup-progress', starting));

    expect(state().installationProgress).toEqual({
      ...starting,
      logs: [
        '[INFO] Stopping the virtual machine',
        'Running: colima start default',
      ],
    });
    expect(state().stopStep).toBe('idle');
  });

  it('reports a finished restart in a toast and reads the profile again', async () => {
    const answers = [runningProfile(8), runningProfile(4)];
    const backend = mockBackend({ colimaVm: async () => answers.shift()! });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    toast.success.mockClear();
    act(() => actions().changeSetting('cpus', 4));

    vi.useFakeTimers();
    await act(() => actions().handleRestartEngine());

    expect(state().installationStep).toBe('validating');
    expect(toast.success).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();

    expect(state().installationStep).toBe('complete');
    expect(state().installationProgress.logs).toContain(
      '[INFO] Engine restarted successfully'
    );
    expect(toast.success).toHaveBeenCalledWith('Engine restarted');
    await waitFor(() =>
      expect(state().colimaVm?.profile.settings.cpus).toBe(4)
    );
    expect(state().changes).toEqual({});
    expect(backend.count('get_colima_vm')).toBe(2);
  });

  it('does not report a start in a toast, since only a restart replaces a running engine', async () => {
    mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    toast.success.mockClear();
    await act(() => actions().handleStartEngine());
    await act(flushPromises);

    vi.useFakeTimers();
    await act(() => emit('vm-startup-complete'));
    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(state().installationStep).toBe('complete');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps showing the engine it restarts while Nookat reaches another engine, and looks again once it is back', async () => {
    const restart = later<null>();
    let connected: ConnectedEngine = NOOKAT_COLIMA;
    mockBackend({
      colimaVm: async () => runningProfile(),
      connectedEngine: async () => connected,
      restartEngine: () => restart.promise,
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() =>
      expect(state().engineConnection).toEqual({
        kind: 'connected',
        engine: NOOKAT_COLIMA,
      })
    );

    act(() => {
      actions().handleRestartEngine();
    });
    connected = ORBSTACK;
    await act(() => emit('engine-connected'));
    await act(flushPromises);

    expect(state().engineConnection).toEqual({
      kind: 'connected',
      engine: NOOKAT_COLIMA,
    });

    vi.useFakeTimers();
    await act(async () => restart.answer(null));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();

    await waitFor(() =>
      expect(state().engineConnection).toEqual({
        kind: 'connected',
        engine: ORBSTACK,
      })
    );
  });

  it('looks at the connected engine again after a failed restart', async () => {
    let connected: ConnectedEngine | null = NOOKAT_COLIMA;
    mockBackend({
      colimaVm: async () => runningProfile(),
      connectedEngine: async () => connected,
      restartEngine: async () => {
        connected = null;
        throw 'Failed to start Colima VM: exit status 1';
      },
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() =>
      expect(state().engineConnection.kind).toBe('connected')
    );

    await act(() => actions().handleRestartEngine());

    await waitFor(() =>
      expect(state().engineConnection).toEqual({ kind: 'disconnected' })
    );
  });

  it('reports the reason when the engine fails to restart, and keeps the changes', async () => {
    mockBackend({
      colimaVm: async () => runningProfile(),
      restartEngine: () =>
        Promise.reject('Failed to start Colima VM: exit status 1'),
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    toast.success.mockClear();
    act(() => actions().changeSetting('cpus', 4));

    await act(() => actions().handleRestartEngine());

    expect(state().installationStep).toBe('error');
    expect(state().installationOperation).toBe('restart');
    expect(state().error).toBe('Failed to start Colima VM: exit status 1');
    expect(state().changes).toEqual({ cpus: 4 });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('goes back to idle two seconds after a stop, with fresh engine info', async () => {
    const backend = mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    vi.useFakeTimers();
    await act(() => emit('vm-stop-complete', null));
    const loadsAfterStop = engineLoads(backend);

    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(state().stopStep).toBe('complete');
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(state().stopStep).toBe('idle');
    expect(engineLoads(backend)).toEqual({
      dockerInfo: loadsAfterStop.dockerInfo + 1,
      colimaVm: loadsAfterStop.colimaVm + 1,
    });
  });

  it('leaves the engine alone once Settings close while a start is being validated', async () => {
    const backend = mockBackend();
    const { state, actions, unmount } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    await act(() => actions().handleStartEngine());
    await act(flushPromises);
    vi.useFakeTimers();
    await act(() => emit('vm-startup-complete'));
    const loadsWhileOpen = engineLoads(backend);

    unmount();
    await vi.advanceTimersByTimeAsync(2000);

    expect(engineLoads(backend)).toEqual(loadsWhileOpen);
  });

  it('leaves the engine alone once Settings close right after a stop', async () => {
    const backend = mockBackend();
    const { state, actions, unmount } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    await act(() => actions().handleStopEngine());
    await act(flushPromises);
    vi.useFakeTimers();
    await act(() => emit('vm-stop-complete', null));
    const loadsWhileOpen = engineLoads(backend);

    unmount();
    await vi.advanceTimersByTimeAsync(2000);

    expect(engineLoads(backend)).toEqual(loadsWhileOpen);
  });

  it('switches docker to Colima and reads the context again', async () => {
    const backend = mockBackend();
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    await act(() => actions().switchDockerToColima());

    expect(backend.count('use_colima_docker_context_command')).toBe(1);
    expect(backend.count('get_colima_vm')).toBe(2);
    expect(state().isSwitchingDockerContext).toBe(false);
    expect(state().dockerContextError).toBeNull();
  });

  it('explains why docker could not be switched to Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      switchDockerContext: () =>
        Promise.reject('context "colima" does not exist'),
    });
    const { state, actions } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    await act(() => actions().switchDockerToColima());

    expect(state().dockerContextError).toBe('context "colima" does not exist');
    expect(state().isSwitchingDockerContext).toBe(false);
  });
});

describe('Colima that changes outside of the page', () => {
  it('follows a stop and a start in a terminal', async () => {
    let vm = runningProfile();
    mockBackend({ colimaVm: async () => vm });
    const { state, rerender } = renderEngineSettings();
    const status = () => state().colimaVm?.profile.status;
    await waitFor(() => expect(status()).toBe('Running'));

    engine.status = NOT_ANSWERING;
    rerender();
    await act(flushPromises);
    vm = stoppedProfile();
    engine.status = COLIMA_STOPPED;
    rerender();
    await waitFor(() => expect(status()).toBe('Stopped'));

    vm = runningProfile();
    engine.status = RUNNING;
    rerender();
    await waitFor(() => expect(status()).toBe('Running'));
  });

  it('keeps the changes that the user has not applied yet', async () => {
    mockBackend({
      colimaVm: inOrder(
        async () => runningProfile(),
        async () => stoppedProfile()
      ),
    });
    const { state, actions, rerender } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    act(() => actions().changeSetting('cpus', 4));

    engine.status = COLIMA_STOPPED;
    rerender();

    await waitFor(() =>
      expect(state().colimaVm?.profile.status).toBe('Stopped')
    );
    expect(state().changes).toEqual({ cpus: 4 });
  });

  it('is not read again while the same status is reported', async () => {
    const backend = mockBackend();
    const { state, rerender } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());

    engine.status = { Running: 'Docker' };
    rerender();
    await act(flushPromises);

    expect(backend.count('get_colima_vm')).toBe(1);
  });

  it('is not read in the middle of a restart', async () => {
    const backend = mockBackend({
      restartEngine: () => new Promise<null>(() => {}),
    });
    const { state, actions, rerender } = renderEngineSettings();
    await waitFor(() => expect(state().colimaVm).not.toBeNull());
    act(() => {
      actions().handleRestartEngine();
    });

    engine.status = COLIMA_STOPPED;
    rerender();
    await act(flushPromises);

    expect(backend.count('get_colima_vm')).toBe(1);
  });

  it.each(['handleStartEngine', 'handleRestartEngine'] as const)(
    'is read again when %s fails',
    async operation => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const fail = () => Promise.reject('the machine did not start');
      mockBackend({
        startEngine: fail,
        restartEngine: fail,
        colimaVm: inOrder(
          async () => runningProfile(),
          async () => stoppedProfile()
        ),
      });
      const { state, actions } = renderEngineSettings();
      await waitFor(() => expect(state().colimaVm).not.toBeNull());

      await act(() => actions()[operation]());

      await waitFor(() =>
        expect(state().colimaVm?.profile.status).toBe('Stopped')
      );
      expect(state().error).toBe('the machine did not start');
    }
  );
});
