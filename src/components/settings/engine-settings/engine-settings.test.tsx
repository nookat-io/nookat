import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineSettings } from './engine-settings';
import { ConnectedEngine } from './types';
import { ContainerState } from '../../containers/container-types';
import { TerminalSetup } from '../terminal-settings/types';
import {
  announceSetup,
  ENGINE_PROGRAMS_PLAN,
  engineSetup,
  later,
} from '../../../tests/engine-setup';
import { ENGINE_LICENSES } from '../../../tests/engine-licenses';
import {
  COLIMA_OPTION,
  CONFIG_COMMANDS,
  usingDetectedEngine,
  usingNookatEngine,
} from '../../../tests/engine-options';
import { EngineChoice } from '../../../types/config';
import { EngineSetup } from '../../../types/engine-setup';
import { EngineState } from '../../../types/engine-state';
import { EngineStatus, OperatingSystem } from '../../../types/engine-status';

const engineStatus = vi.hoisted(() => ({
  current: 'Unknown' as EngineStatus,
  operatingSystem: 'macos' as OperatingSystem,
  isChecking: false,
  refetch: vi.fn(async () => {}),
}));

vi.mock('../../../hooks/use-engine-status', () => ({
  useEngineStatus: () => ({
    status: engineStatus.current,
    refetch: engineStatus.refetch,
    isChecking: engineStatus.isChecking,
    colimaManaged: true,
    operatingSystem: engineStatus.operatingSystem,
    timeline: null,
  }),
}));

const engineSnapshot = vi.hoisted(() => ({
  current: null as EngineState | null,
}));

vi.mock('../../../hooks/use-engine-state', () => ({
  useEngineState: () => ({ engineState: engineSnapshot.current }),
}));

afterEach(() => {
  engineSnapshot.current = null;
  engineStatus.current = 'Unknown';
  engineStatus.operatingSystem = 'macos';
  engineStatus.isChecking = false;
});

const snapshotOfContainers = (
  version: number,
  states: Record<string, ContainerState>
): EngineState => ({
  containers: Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, { id, state }])
  ),
  images: {},
  volumes: {},
  networks: {},
  engine_status: { Running: 'Docker' },
  engine_timeline: {
    status_since: '2026-01-01T00:00:00Z',
    last_reachable_at: '2026-01-01T00:00:00Z',
  },
  version,
  last_updated: '2026-11-25T00:00:00Z',
});

const statValue = (label: string) =>
  screen.getByText(label).closest('dt')?.nextElementSibling?.textContent;

const APPLE_SILICON = {
  cpus: 12,
  memory_gib: 36,
  architecture: 'aarch64',
  supports_vz: true,
};

const COLIMA_PROFILE = { choice: EngineChoice.DetectedEngine, name: 'default' };
const NOOKAT_PROFILE = { choice: EngineChoice.NookatEngine, name: 'nookat' };

const tunedProfile = (
  profile: typeof COLIMA_PROFILE,
  status: string,
  activatesDockerContext: boolean
) => ({
  ...profile,
  status,
  activates_docker_context: activatesDockerContext,
  settings: {
    cpus: 8,
    memory_gib: 8,
    disk_gib: 100,
    architecture: 'aarch64',
    vm_type: 'vz',
    rosetta: true,
    mount_inotify: false,
  },
});

const ORBSTACK_CONTEXT = {
  name: 'orbstack',
  host: 'unix:///Users/me/.orbstack/run/docker.sock',
  uses_colima: false,
};

const ORBSTACK_ENGINE: ConnectedEngine = {
  name: 'OrbStack',
  endpoint: 'unix:///Users/me/.orbstack/run/docker.sock',
  is_managed_colima: false,
};

const NOOKAT_COLIMA_ENGINE: ConnectedEngine = {
  name: 'Colima',
  endpoint: 'unix:///Users/me/.colima/default/docker.sock',
  is_managed_colima: true,
};

const NOOKAT_ENGINE: ConnectedEngine = {
  name: 'Nookat Engine',
  endpoint: 'unix:///Users/me/.nookat/vm/nookat/docker.sock',
  is_managed_colima: true,
};

interface Backend {
  colimaSupported?: boolean;
  connectedEngine?: {
    beforeSwitch: ConnectedEngine | null;
    afterSwitch?: ConnectedEngine;
  };
  identificationError?: { current: string | null };
  profile?: () => typeof COLIMA_PROFILE;
  profileStatus?: string;
  readVm?: () => Promise<unknown> | null;
  activatesDockerContext?: boolean;
  otherEngineAnswers?: boolean;
  colimaInstalled?: boolean;
  isColimaInstalled?: () => boolean;
  runningSetup?: EngineSetup | null;
  dockerContext?: typeof ORBSTACK_CONTEXT | null;
  operatingSystem?: { beforeSwitch: string; afterSwitch: string };
  engineOptions?: () => unknown;
  chooseEngine?: () => unknown;
  startSetup?: () => unknown;
  currentSetup?: () => EngineSetup | null;
  engineLicenses?: () => unknown;
  terminalSetup?: TerminalSetup | null;
}

function mockBackend({
  colimaSupported = true,
  connectedEngine = { beforeSwitch: null },
  identificationError,
  profile = () => COLIMA_PROFILE,
  profileStatus = 'Stopped',
  readVm = () => null,
  activatesDockerContext = true,
  otherEngineAnswers = false,
  colimaInstalled = true,
  isColimaInstalled = () => colimaInstalled,
  runningSetup = null,
  dockerContext = null,
  operatingSystem,
  engineOptions = () => null,
  chooseEngine = () => null,
  startSetup = () => engineSetup(),
  currentSetup = () => runningSetup,
  engineLicenses = () => [],
  terminalSetup = null,
}: Backend = {}) {
  const startRequests: unknown[] = [];
  const restartRequests: unknown[] = [];
  const contextSwitches: unknown[] = [];
  const choices: unknown[] = [];
  const calls: string[] = [];
  mockIPC(
    (cmd, args) => {
      calls.push(cmd);
      switch (cmd) {
        case 'is_colima_supported':
          return colimaSupported;
        case 'get_connected_engine':
          if (identificationError?.current) {
            return Promise.reject(identificationError.current);
          }
          return contextSwitches.length > 0 && connectedEngine.afterSwitch
            ? connectedEngine.afterSwitch
            : connectedEngine.beforeSwitch;
        case 'get_terminal_setup':
          return terminalSetup;
        case 'get_engine_licenses':
          return engineLicenses();
        case 'check_colima_availability':
          return isColimaInstalled();
        case 'get_binary_install_plan':
          return ENGINE_PROGRAMS_PLAN;
        case 'get_engine_setup':
          return currentSetup();
        case 'set_up_nookat_engine':
          return startSetup();
        case 'get_engine_options':
          return engineOptions();
        case 'update_engine_choice':
          choices.push(args);
          return chooseEngine();
        case 'get_config':
        case 'plugin:autostart|is_enabled':
          return CONFIG_COMMANDS[cmd]?.({});
        case 'use_colima_docker_context_command':
          contextSwitches.push(args);
          return null;
        case 'get_docker_info':
          if (operatingSystem) {
            return {
              operating_system:
                contextSwitches.length === 0
                  ? operatingSystem.beforeSwitch
                  : operatingSystem.afterSwitch,
            };
          }
          if (otherEngineAnswers) {
            return { server_version: '28.0.0', ncpu: 12 };
          }
          return null;
        case 'get_colima_vm':
          return (
            readVm() ?? {
              profile: tunedProfile(
                profile(),
                profileStatus,
                activatesDockerContext
              ),
              host: APPLE_SILICON,
              warnings: [],
              docker_context: dockerContext,
            }
          );
        case 'start_colima_vm_command':
          startRequests.push(args);
          return null;
        case 'restart_colima_vm_command':
          restartRequests.push(args);
          return new Promise(() => {});
        default:
          throw new Error(`Unexpected command ${cmd}`);
      }
    },
    { shouldMockEvents: true }
  );
  return {
    startRequests,
    restartRequests,
    contextSwitches,
    choices,
    stops: () => calls.filter(call => /stop/.test(call)),
    count: (cmd: string) => calls.filter(call => call === cmd).length,
  };
}

const engineSection = (name: string | RegExp) =>
  screen.findByRole('button', { name });

const engineHeading = (name: string) =>
  screen.findByRole('heading', { level: 2, name });

describe('EngineSettings', () => {
  it('shows the container counts of each pushed snapshot without loading docker info again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      otherEngineAnswers: true,
    });
    engineSnapshot.current = snapshotOfContainers(1, {
      web: ContainerState.Running,
      db: ContainerState.Running,
      job: ContainerState.Exited,
    });
    const { rerender } = render(<EngineSettings />);

    await engineHeading('Containers');
    expect(statValue('Running')).toBe('2');
    expect(statValue('Stopped')).toBe('1');
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));
    const dockerInfoLoads = backend.count('get_docker_info');

    engineSnapshot.current = snapshotOfContainers(2, {
      web: ContainerState.Running,
      db: ContainerState.Exited,
      job: ContainerState.Exited,
    });
    rerender(<EngineSettings />);
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));

    expect(statValue('Running')).toBe('1');
    expect(statValue('Stopped')).toBe('2');
    expect(backend.count('get_docker_info')).toBe(dockerInfoLoads);
  });

  it('names the engine Nookat is connected to and folds Colima under it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { startRequests } = mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      otherEngineAnswers: true,
    });
    render(<EngineSettings />);

    expect(
      await screen.findByText('unix:///Users/me/.orbstack/run/docker.sock')
    ).toBeInTheDocument();
    expect(screen.getByText(/^Nookat is connected through/)).toHaveTextContent(
      'Nookat is connected through unix:///Users/me/.orbstack/run/docker.sock'
    );
    expect(await engineHeading('OrbStack')).toBeInTheDocument();
    const section = await engineSection('Use Colima instead of OrbStack');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(
        screen.getByRole('heading', { name: 'Use Colima instead of OrbStack' })
      ).getByRole('button')
    ).toBe(section);
    expect(
      screen.queryByRole('button', { name: 'Start Engine' })
    ).not.toBeInTheDocument();

    await user.click(section);

    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Colima is a second engine')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Nookat uses OrbStack. Colima runs its own Linux VM next to it, with its own CPU, memory and disk.'
      )
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Colima is installed but not running. Starting it switches Nookat and docker commands in your terminal from OrbStack to Colima.'
      )
    ).toBeInTheDocument();
    expect(startRequests).toEqual([]);
  });

  it('says that starting Colima leaves Nookat on OrbStack when its profile does not switch the Docker context', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      activatesDockerContext: false,
    });
    render(<EngineSettings />);

    await user.click(await engineSection('Use Colima instead of OrbStack'));

    expect(
      await screen.findByText(
        'Colima is installed but not running. This Colima profile does not switch the Docker context when it starts, so Nookat and docker commands in your terminal stay on OrbStack until you switch them to Colima.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Starting it switches/)).not.toBeInTheDocument();
  });

  it('says when it cannot tell which engine Nookat uses, and finds it on retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const identificationError = {
      current: 'Failed to get Docker info: connection reset' as string | null,
    };
    mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      identificationError,
      otherEngineAnswers: true,
    });
    render(<EngineSettings />);

    expect(
      await screen.findByText(
        'Nookat could not tell which engine it is connected to: Failed to get Docker info: connection reset'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Nookat is not connected to an engine')
    ).not.toBeInTheDocument();
    expect(await engineHeading('Container engine')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Colima is installed but the engine is not running. Start the engine to begin using Docker.'
      )
    ).toBeInTheDocument();

    identificationError.current = null;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await engineSection('Use Colima instead of OrbStack')
    ).toBeInTheDocument();
    expect(screen.getByText(/^Nookat is connected through/)).toHaveTextContent(
      'Nookat is connected through unix:///Users/me/.orbstack/run/docker.sock'
    );
    expect(
      screen.queryByRole('button', { name: 'Retry' })
    ).not.toBeInTheDocument();
  });

  it('says why Nookat is not connected when the engine is unreachable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    engineStatus.current = {
      Unreachable: {
        kind: 'ColimaNotRunning',
        choice: EngineChoice.DetectedEngine,
        profile: 'default',
        vm: 'Stopped',
      },
    };
    mockBackend();
    render(<EngineSettings />);

    expect(
      await screen.findByText(
        'Nookat is not connected to an engine. Colima is stopped.'
      )
    ).toBeInTheDocument();
  });

  it('keeps calling a stopped Colima of the user Colima, also with a profile called nookat', async () => {
    engineStatus.current = {
      Unreachable: {
        kind: 'ColimaNotRunning',
        choice: EngineChoice.DetectedEngine,
        profile: 'nookat',
        vm: 'Stopped',
      },
    };
    mockBackend({
      profile: () => ({ ...COLIMA_PROFILE, name: 'nookat' }),
    });
    render(<EngineSettings />);

    expect(await engineHeading('Colima (nookat)')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Nookat is not connected to an engine. Colima (nookat) is stopped.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Colima profile "nookat" is stopped. Changes apply when the engine starts.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toHaveAccessibleDescription('Set when the profile was created');
  });

  it.each([
    [
      'Stopped',
      'Nookat Engine is not running. Start the engine to begin using Docker.',
    ],
    ['Running', 'Nookat Engine is running.'],
  ])(
    'names Nookat Engine in the engine row while its connection cannot be identified (%s)',
    async (profileStatus, message) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockBackend({
        identificationError: { current: 'connection reset' },
        profile: () => NOOKAT_PROFILE,
        profileStatus,
      });
      const { container } = render(<EngineSettings />);

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByText('Nookat Engine')).toBeInTheDocument();
      expect(container).not.toHaveTextContent(/colima/i);
    }
  );

  it('reads the virtual machine settings without naming an engine', async () => {
    mockBackend({ readVm: () => new Promise(() => {}) });
    render(<EngineSettings />);

    expect(
      await screen.findByText('Reading the virtual machine settings...')
    ).toBeInTheDocument();
  });

  it('says that the virtual machine settings could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({ readVm: () => Promise.reject('exit status 1') });
    render(<EngineSettings />);

    expect(
      await screen.findByText('Could not read the virtual machine settings')
    ).toBeInTheDocument();
    expect(screen.getByText('exit status 1')).toBeInTheDocument();
  });

  it('keeps Colima management open when Nookat is connected to its own Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      connectedEngine: { beforeSwitch: NOOKAT_COLIMA_ENGINE },
      profileStatus: 'Running',
    });
    render(<EngineSettings />);

    expect(await engineHeading('Colima')).toBeInTheDocument();
    expect(screen.getByText(/^Nookat is connected through/)).toHaveTextContent(
      'Nookat is connected through unix:///Users/me/.colima/default/docker.sock'
    );
    expect(
      await screen.findByRole('button', { name: 'Stop Engine' })
    ).toBeEnabled();
    expect(await engineHeading('VM resources')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { expanded: true })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Colima is a second engine')
    ).not.toBeInTheDocument();
  });

  it('says so when Nookat is not connected to any engine and offers Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend();
    render(<EngineSettings />);

    expect(
      await screen.findByText('Nookat is not connected to an engine')
    ).toBeInTheDocument();
    expect(await engineHeading('Colima')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Start Engine' })
    ).toBeEnabled();
    expect(await engineHeading('VM resources')).toBeInTheDocument();
  });

  it('does not offer Colima instead of the engine on a platform without Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    engineStatus.operatingSystem = 'linux';
    mockBackend({
      colimaSupported: false,
      connectedEngine: {
        beforeSwitch: {
          name: 'Docker Engine',
          endpoint: 'unix:///var/run/docker.sock',
          is_managed_colima: false,
        },
      },
      otherEngineAnswers: true,
    });
    render(<EngineSettings />);

    expect(await engineHeading('Docker Engine')).toBeInTheDocument();
    expect(
      await screen.findByText('Nookat uses the engine you run')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /such as Docker Engine, Docker Desktop or Rancher Desktop/
      )
    ).toHaveTextContent(
      /Nookat Engine, which Nookat installs and runs itself, is available on macOS only for now\.$/
    );
    expect(screen.queryByText(/Use Colima instead/)).not.toBeInTheDocument();
  });

  it('shows the resources of the stopped Colima profile instead of 2 CPUs and 2 GB', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend();
    render(<EngineSettings />);

    await waitFor(() =>
      expect(screen.getByLabelText('CPU cores')).toHaveValue(8)
    );
    expect(screen.getByLabelText('Memory (GB)')).toHaveValue(8);
    expect(screen.getByLabelText('Disk (GB)')).toHaveValue(100);
  });

  it('starts a tuned profile without sending resources, so Colima keeps them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { startRequests } = mockBackend();
    render(<EngineSettings />);
    await waitFor(() =>
      expect(screen.getByLabelText('CPU cores')).toHaveValue(8)
    );

    await user.click(screen.getByRole('button', { name: 'Start Engine' }));

    expect(startRequests).toEqual([{ changes: {} }]);
  });

  it('shows the engine starting in its header and blocks a second start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    mockBackend();
    render(<EngineSettings />);
    const start = await screen.findByRole('button', { name: 'Start Engine' });
    await waitFor(() => expect(start).toBeEnabled());

    await user.click(start);

    expect(await screen.findByText('Starting')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Engine' })).toBeDisabled();
  });

  it('restarts a running Colima with the resources changed in the form and shows it restarting', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { restartRequests } = mockBackend({
      connectedEngine: { beforeSwitch: NOOKAT_COLIMA_ENGINE },
      profileStatus: 'Running',
    });
    render(<EngineSettings />);
    const cpuCores = await screen.findByLabelText('CPU cores');
    await waitFor(() => expect(cpuCores).toHaveValue(8));
    expect(
      screen.getAllByRole('button', { name: 'Restart Engine' })
    ).toHaveLength(1);

    await user.clear(cpuCores);
    await user.type(cpuCores, '4');
    const applyChanges = screen
      .getByText('Restart the engine to apply these changes')
      .closest('[data-tone]') as HTMLElement;
    await user.click(
      within(applyChanges).getByRole('button', { name: 'Restart Engine' })
    );

    expect(restartRequests).toEqual([{ changes: { cpus: 4 } }]);
    expect(await screen.findByText('Restarting')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restarting...' })
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stop Engine' })).toBeDisabled();
    expect(screen.getByLabelText('CPU cores')).toBeDisabled();
  });

  it('sends only the resource the user changed in the form', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { startRequests } = mockBackend();
    render(<EngineSettings />);
    const cpuCores = await screen.findByLabelText('CPU cores');
    await waitFor(() => expect(cpuCores).toHaveValue(8));

    await user.clear(cpuCores);
    await user.type(cpuCores, '4');
    await user.click(screen.getByRole('button', { name: 'Start Engine' }));

    expect(startRequests).toEqual([{ changes: { cpus: 4 } }]);
  });

  it('offers to start Colima while another Docker engine answers, because that engine is not the Colima VM', async () => {
    mockBackend({ otherEngineAnswers: true });
    render(<EngineSettings />);

    expect(
      await screen.findByRole('button', { name: 'Start Engine' })
    ).toBeEnabled();
    expect(screen.getByLabelText('CPU cores')).toHaveValue(8);
  });

  const setupButton = () =>
    screen.findByRole('button', { name: 'Set up Nookat Engine' });

  it.each([true, false])(
    'shows the setup of Nookat Engine instead of Colima without an engine (Colima programs installed: %s)',
    async colimaInstalled => {
      engineStatus.current = { Unreachable: { kind: 'NoDockerCli' } };
      const backend = mockBackend({
        colimaInstalled,
        profileStatus: 'Missing',
      });
      render(<EngineSettings />);

      expect(await setupButton()).toBeEnabled();
      await waitFor(() =>
        expect(backend.count('check_colima_availability')).toBe(1)
      );
      await act(() => new Promise(resolve => setTimeout(resolve, 0)));

      expect(await engineHeading('Nookat Engine')).toBeInTheDocument();
      expect(await engineHeading('Container engine')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Start Engine' })
      ).not.toBeInTheDocument();
      expect(screen.queryByText('VM resources')).not.toBeInTheDocument();
    }
  );

  it('offers Nookat Engine when the chosen engine does not answer and Colima is not installed', async () => {
    engineStatus.current = {
      Unreachable: {
        kind: 'Endpoint',
        engine: 'OrbStack',
        endpoint: ORBSTACK_ENGINE.endpoint,
        failure: { kind: 'NothingThere' },
      },
    };
    mockBackend({ colimaInstalled: false });
    render(<EngineSettings />);

    expect(await setupButton()).toBeEnabled();
  });

  it('keeps showing a running setup although its programs already count as an installed Colima', async () => {
    engineStatus.current = {
      Unreachable: {
        kind: 'Endpoint',
        engine: 'OrbStack',
        endpoint: ORBSTACK_ENGINE.endpoint,
        failure: { kind: 'NothingThere' },
      },
    };
    mockBackend({ runningSetup: engineSetup({ step: 'DownloadImage' }) });
    render(<EngineSettings />);

    expect(await screen.findByText(/^About 330 MB\./)).toBeInTheDocument();
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));
    expect(
      screen.getByRole('button', { name: 'Setting up...' })
    ).toBeDisabled();
    expect(screen.queryByText('VM resources')).not.toBeInTheDocument();
  });

  it('shows the machine of Nookat Engine as soon as its setup completes', async () => {
    const user = userEvent.setup();
    engineStatus.current = { Unreachable: { kind: 'NoEngine' } };
    const connectedEngine: Backend['connectedEngine'] = { beforeSwitch: null };
    const colima = { colimaInstalled: false };
    const backend = mockBackend({
      connectedEngine,
      isColimaInstalled: () => colima.colimaInstalled,
      profileStatus: 'Running',
    });
    render(<EngineSettings />);
    await user.click(await setupButton());
    expect(backend.count('set_up_nookat_engine')).toBe(1);

    colima.colimaInstalled = true;
    connectedEngine.beforeSwitch = NOOKAT_ENGINE;
    engineStatus.current = { Running: 'Docker' };
    engineStatus.refetch.mockClear();
    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(engineStatus.refetch).toHaveBeenCalledTimes(1);
    expect(await engineHeading('VM resources')).toBeInTheDocument();
    expect(screen.getByLabelText('CPU cores')).toHaveValue(8);
    expect(await engineHeading('Nookat Engine')).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Setup steps' })
    ).not.toBeInTheDocument();
  });

  it('shows no Colima section next to a connected engine when Colima is not installed', async () => {
    engineStatus.current = { Running: 'Docker' };
    const backend = mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      otherEngineAnswers: true,
      colimaInstalled: false,
    });
    render(<EngineSettings />);

    expect(await engineHeading('OrbStack')).toBeInTheDocument();
    await waitFor(() =>
      expect(backend.count('check_colima_availability')).toBe(1)
    );
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));

    expect(screen.queryByText(/Use Colima instead/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Set up Nookat Engine' })
    ).not.toBeInTheDocument();
  });

  it('warns that Nookat and terminal docker commands use OrbStack while Colima runs, and switches both to Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { contextSwitches } = mockBackend({
      connectedEngine: { beforeSwitch: ORBSTACK_ENGINE },
      profileStatus: 'Running',
      dockerContext: ORBSTACK_CONTEXT,
    });
    render(<EngineSettings />);
    await user.click(await engineSection('Use Colima instead of OrbStack'));

    expect(
      await screen.findByText(
        'Nookat and docker commands in your terminal use OrbStack'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The current Docker context is "orbstack" (unix:///Users/me/.orbstack/run/docker.sock). Switch it to Colima to use this VM.'
      )
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch to Colima' }));

    expect(contextSwitches).toHaveLength(1);
  });

  it('names only the engine Nookat uses when the terminal context points somewhere else', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { contextSwitches } = mockBackend({
      connectedEngine: {
        beforeSwitch: {
          ...ORBSTACK_ENGINE,
          endpoint: 'unix:///var/run/docker.sock',
        },
      },
      profileStatus: 'Running',
      dockerContext: {
        name: 'desktop-linux',
        host: 'unix:///Users/me/.docker/run/docker.sock',
        uses_colima: false,
      },
    });
    render(<EngineSettings />);
    await user.click(await engineSection('Use Colima instead of OrbStack'));

    expect(
      await screen.findByText('Nookat uses OrbStack, not Colima')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The current Docker context is "desktop-linux" (unix:///Users/me/.docker/run/docker.sock). Switch it to Colima to use this VM.'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/docker commands in your terminal use OrbStack/)
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch to Colima' }));

    expect(contextSwitches).toHaveLength(1);
  });

  it('warns that terminal docker commands reach another engine while Nookat uses Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { contextSwitches } = mockBackend({
      connectedEngine: { beforeSwitch: NOOKAT_COLIMA_ENGINE },
      profileStatus: 'Running',
      dockerContext: ORBSTACK_CONTEXT,
    });
    render(<EngineSettings />);

    expect(
      await screen.findByText(
        'docker commands in your terminal use another engine'
      )
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Use Colima for docker commands' })
    );

    expect(contextSwitches).toHaveLength(1);
  });

  it('shows the Colima engine in Engine Status once docker commands switch to it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    mockBackend({
      connectedEngine: {
        beforeSwitch: ORBSTACK_ENGINE,
        afterSwitch: NOOKAT_COLIMA_ENGINE,
      },
      profileStatus: 'Running',
      dockerContext: ORBSTACK_CONTEXT,
      operatingSystem: {
        beforeSwitch: 'OrbStack',
        afterSwitch: 'Ubuntu 24.04.3 LTS',
      },
    });
    render(<EngineSettings />);

    expect(
      await screen.findByText('OrbStack', { selector: 'dd' })
    ).toBeInTheDocument();
    await user.click(await engineSection('Use Colima instead of OrbStack'));
    await user.click(
      await screen.findByRole('button', { name: 'Switch to Colima' })
    );

    expect(await screen.findByText('Ubuntu 24.04.3 LTS')).toBeInTheDocument();
    expect(screen.getByText(/^Nookat is connected through/)).toHaveTextContent(
      'Nookat is connected through unix:///Users/me/.colima/default/docker.sock'
    );
    expect(await engineHeading('Colima')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Use Colima instead/ })
    ).not.toBeInTheDocument();
  });

  it('confirms when terminal docker commands already reach Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBackend({
      profileStatus: 'Running',
      dockerContext: {
        name: 'colima',
        host: 'unix:///Users/me/.colima/default/docker.sock',
        uses_colima: true,
      },
    });
    render(<EngineSettings />);

    expect(
      await screen.findByText(/docker commands in your terminal use Colima/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Use Colima for docker commands' })
    ).not.toBeInTheDocument();
  });
});

describe('EngineSettings with a choice of the engine', () => {
  const RUNNING: EngineStatus = { Running: 'Docker' };
  const ORBSTACK_IS_STOPPED: EngineStatus = {
    Unreachable: {
      kind: 'Endpoint',
      engine: 'OrbStack',
      endpoint: ORBSTACK_ENGINE.endpoint,
      failure: { kind: 'NothingThere' },
    },
  };
  const FAILED = engineSetup({ status: 'Failed', error: 'no network' });

  const settle = () =>
    act(() => new Promise(resolve => setTimeout(resolve, 0)));
  const option = (name: string) => screen.findByRole('radio', { name });
  const button = (name: string) => screen.getByRole('button', { name });
  const steps = () => screen.queryByRole('list', { name: 'Setup steps' });
  const confirmSwitchTo = async (name: string) => {
    const user = userEvent.setup();
    await user.click(await option(name));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /switch$/i,
      })
    );
  };

  function openSettingsOn(
    first: EngineChoice,
    overrides: Backend = {},
    status: EngineStatus = RUNNING
  ) {
    engineStatus.current = status;
    engineStatus.refetch.mockClear();
    const connected: { beforeSwitch: ConnectedEngine | null } = {
      beforeSwitch: null,
    };
    const mac = { choice: first };
    const connectTo = (choice: EngineChoice) => {
      mac.choice = choice;
      connected.beforeSwitch =
        choice === EngineChoice.NookatEngine ? NOOKAT_ENGINE : ORBSTACK_ENGINE;
    };
    if (status === RUNNING) {
      connectTo(first);
    }
    const backend = mockBackend({
      connectedEngine: connected,
      isColimaInstalled: () => mac.choice === EngineChoice.NookatEngine,
      profile: () =>
        mac.choice === EngineChoice.NookatEngine
          ? NOOKAT_PROFILE
          : COLIMA_PROFILE,
      profileStatus: 'Running',
      engineOptions: () =>
        mac.choice === EngineChoice.NookatEngine
          ? usingNookatEngine()
          : usingDetectedEngine(),
      chooseEngine: () => {
        connectTo(EngineChoice.DetectedEngine);
        return null;
      },
      ...overrides,
    });
    const page = render(<EngineSettings />);
    return { backend, connectTo, page };
  }

  it('names Colima next to a stopped Nookat Engine only where the engine is chosen', async () => {
    openSettingsOn(
      EngineChoice.NookatEngine,
      {
        profileStatus: 'Stopped',
        engineOptions: () => usingNookatEngine(COLIMA_OPTION),
      },
      {
        Unreachable: {
          kind: 'ColimaNotRunning',
          choice: EngineChoice.NookatEngine,
          profile: 'nookat',
          vm: 'Stopped',
        },
      }
    );

    expect(await engineHeading('Nookat Engine')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Nookat is not connected to an engine. Nookat Engine is stopped.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Nookat Engine is stopped. Changes apply when the engine starts.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toHaveAccessibleDescription('Set when the virtual machine was created');

    const choiceSection = (await engineHeading('Choose the engine')).closest(
      'section'
    ) as HTMLElement;
    expect(choiceSection).toHaveTextContent('Colima');
    choiceSection.remove();
    expect(document.body).toHaveTextContent('VM resources');
    expect(document.body).not.toHaveTextContent(/colima/i);
  });

  it('goes from OrbStack to Nookat Engine, back, and shows the steps of a second switch', async () => {
    const second = later<EngineSetup>();
    const answers = [() => engineSetup(), () => second.promise];
    const { backend, connectTo } = openSettingsOn(EngineChoice.DetectedEngine, {
      startSetup: () => answers.shift()!(),
    });
    await confirmSwitchTo('Nookat Engine');

    expect(backend.count('set_up_nookat_engine')).toBe(1);
    await announceSetup({ step: 'StartVm' });
    expect(steps()).toBeInTheDocument();
    expect(await option('OrbStack')).toBeChecked();
    expect(await option('OrbStack')).toBeDisabled();
    expect(await option('Nookat Engine')).toBeDisabled();
    expect(await engineHeading('OrbStack')).toBeInTheDocument();

    connectTo(EngineChoice.NookatEngine);
    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(await engineHeading('VM resources')).toBeInTheDocument();
    expect(steps()).not.toBeInTheDocument();
    expect(await option('Nookat Engine')).toBeChecked();
    expect(await engineHeading('Nookat Engine')).toBeInTheDocument();
    expect(await screen.findByText('OrbStack is running too')).toBeVisible();

    await confirmSwitchTo('OrbStack');
    expect(await engineHeading('OrbStack')).toBeInTheDocument();
    expect(await option('OrbStack')).toBeChecked();

    await confirmSwitchTo('Nookat Engine');
    expect(steps()).toBeInTheDocument();
    expect(button('Setting up...')).toBeDisabled();
    expect(backend.stops()).toEqual([]);
  });

  it.each([
    ['are still being read', () => new Promise(() => {})],
    ['cannot be read', () => Promise.reject('no home directory')],
  ])(
    'selects Nookat Engine after a completed setup while the options %s',
    async (_, answerAfterSetup) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const answers = {
        current: (): unknown => usingDetectedEngine('Running'),
      };
      const { connectTo } = openSettingsOn(EngineChoice.DetectedEngine, {
        engineOptions: () => answers.current(),
      });
      await confirmSwitchTo('Nookat Engine');

      answers.current = answerAfterSetup;
      connectTo(EngineChoice.NookatEngine);
      await announceSetup({ status: 'Complete', step: 'StartVm' });
      await settle();

      expect(steps()).not.toBeInTheDocument();
      expect(await option('Nookat Engine')).toBeChecked();
      expect(await option('OrbStack')).toBeEnabled();
      expect(screen.getByText('OrbStack is running too')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Stop Nookat Engine' })
      ).not.toBeInTheDocument();
    }
  );

  it('goes back to OrbStack and leaves nothing of Nookat Engine on the page', async () => {
    const { backend } = openSettingsOn(EngineChoice.NookatEngine);
    const user = userEvent.setup();
    const cpuCores = await screen.findByLabelText('CPU cores');
    await user.clear(cpuCores);
    await user.type(cpuCores, '4');
    const machineReads = backend.count('get_colima_vm');
    const optionReads = backend.count('get_engine_options');
    const connectionReads = backend.count('get_connected_engine');

    await confirmSwitchTo('OrbStack');

    expect(await engineHeading('OrbStack')).toBeInTheDocument();
    await settle();
    expect(backend.choices).toEqual([{ choice: 'detected_engine' }]);
    expect(await option('OrbStack')).toBeChecked();
    expect(engineStatus.refetch).toHaveBeenCalledTimes(1);
    expect(backend.count('get_connected_engine')).toBe(connectionReads + 1);
    expect(backend.count('get_engine_options')).toBeGreaterThan(optionReads);
    expect(backend.count('get_colima_vm')).toBe(machineReads);
    expect(screen.queryByText('VM resources')).not.toBeInTheDocument();
    expect(screen.queryByText(/apply these changes/)).not.toBeInTheDocument();
    expect(steps()).not.toBeInTheDocument();
    expect(backend.stops()).toEqual([]);
  });

  it('goes back although the programs of Nookat Engine are deleted', async () => {
    const { backend } = openSettingsOn(
      EngineChoice.NookatEngine,
      { isColimaInstalled: () => false },
      { Unreachable: { kind: 'NoDockerCli' } }
    );
    expect(
      await screen.findByRole('button', { name: 'Set up Nookat Engine' })
    ).toBeEnabled();

    await confirmSwitchTo('OrbStack');
    engineStatus.current = RUNNING;
    await settle();

    expect(backend.choices).toEqual([{ choice: 'detected_engine' }]);
    expect(await option('OrbStack')).toBeChecked();
    expect(
      screen.queryByRole('button', { name: 'Set up Nookat Engine' })
    ).not.toBeInTheDocument();
  });

  it('stays on Colima after a failed setup and shows its page again', async () => {
    const { backend } = openSettingsOn(EngineChoice.DetectedEngine, {
      connectedEngine: { beforeSwitch: NOOKAT_COLIMA_ENGINE },
      isColimaInstalled: () => true,
      engineOptions: () =>
        usingDetectedEngine('NotSetUp', {
          ...NOOKAT_COLIMA_ENGINE,
          state: 'Running',
        }),
    });
    expect(
      await screen.findByRole('button', { name: 'Stop Engine' })
    ).toBeEnabled();
    await confirmSwitchTo('Nookat Engine');
    await announceSetup(FAILED);
    expect(button('Continue setup')).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Stop Engine' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('VM resources')).not.toBeInTheDocument();

    await userEvent.setup().click(button('Stay on Colima'));

    expect(
      await screen.findByRole('button', { name: 'Stop Engine' })
    ).toBeEnabled();
    expect(await engineHeading('VM resources')).toBeInTheDocument();
    expect(backend.choices).toEqual([{ choice: 'detected_engine' }]);
    expect(steps()).not.toBeInTheDocument();
    expect(await option('Colima')).toBeChecked();
    expect(backend.stops()).toEqual([]);
  });

  it('offers to stay on OrbStack when the setup did not start, and says why that failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const answers = [() => Promise.reject('disk is full'), () => null];
    openSettingsOn(EngineChoice.DetectedEngine, {
      startSetup: () => Promise.reject('no home directory'),
      chooseEngine: () => answers.shift()!(),
    });
    const user = userEvent.setup();
    await confirmSwitchTo('Nookat Engine');
    expect(await screen.findByText('no home directory')).toBeInTheDocument();
    expect(screen.getByText('The setup did not start')).toBeInTheDocument();

    await user.click(button('Stay on OrbStack'));
    expect(await screen.findByText('disk is full')).toBeInTheDocument();
    expect(screen.getByText('Could not switch the engine')).toBeInTheDocument();
    expect(screen.getByText('no home directory')).toBeInTheDocument();

    await user.click(button('Stay on OrbStack'));
    await waitFor(() =>
      expect(screen.queryByText('no home directory')).not.toBeInTheDocument()
    );
    expect(
      screen.queryByRole('button', { name: 'Set up Nookat Engine' })
    ).not.toBeInTheDocument();
  });

  it('drops a failed setup that the backend forgot when the engine stopped', async () => {
    const known = { setup: FAILED as EngineSetup | null };
    const { page } = openSettingsOn(EngineChoice.DetectedEngine, {
      currentSetup: () => known.setup,
    });
    await screen.findByRole('button', { name: 'Continue setup' });

    known.setup = null;
    engineStatus.current = ORBSTACK_IS_STOPPED;
    page.rerender(<EngineSettings />);

    await waitFor(() => expect(steps()).not.toBeInTheDocument());
    expect(
      screen.queryByRole('button', { name: 'Stay on OrbStack' })
    ).not.toBeInTheDocument();
    expect(await option('OrbStack')).toBeChecked();
  });

  it('drops a failed setup that the backend forgot when Nookat reconnected to a running engine', async () => {
    const known = { setup: FAILED as EngineSetup | null };
    openSettingsOn(EngineChoice.DetectedEngine, {
      currentSetup: () => known.setup,
    });
    await screen.findByRole('button', { name: 'Continue setup' });

    known.setup = null;
    await act(() => emit('engine-connected'));

    await waitFor(() => expect(steps()).not.toBeInTheDocument());
    expect(
      screen.queryByRole('button', { name: 'Stay on OrbStack' })
    ).not.toBeInTheDocument();
  });

  it('shows neither a setup nor Colima when the chosen OrbStack is stopped', async () => {
    const answer = later<unknown>();
    const { backend } = openSettingsOn(
      EngineChoice.DetectedEngine,
      { engineOptions: () => answer.promise },
      ORBSTACK_IS_STOPPED
    );
    const showsOnlyTheChoice = () => {
      expect(
        screen.queryByRole('button', { name: 'Set up Nookat Engine' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(
          /Checking engine setup|Reading the virtual machine settings/
        )
      ).not.toBeInTheDocument();
      expect(screen.queryByText('VM resources')).not.toBeInTheDocument();
    };
    await waitFor(() =>
      expect(backend.count('check_colima_availability')).toBe(1)
    );
    await settle();
    showsOnlyTheChoice();

    await act(async () => answer.answer(usingDetectedEngine('NotSetUp')));

    expect(await option('OrbStack')).toBeChecked();
    showsOnlyTheChoice();
    expect(backend.count('get_colima_vm')).toBe(0);
  });

  describe('with an interrupted setup and a stopped OrbStack', () => {
    const SETUP_IS_ON_OFFER: EngineStatus = {
      Unreachable: {
        kind: 'UnchosenEndpoint',
        engine: 'OrbStack',
        endpoint: ORBSTACK_ENGINE.endpoint,
        failure: { kind: 'NothingThere' },
      },
    };
    const offeredSetup = () =>
      screen.queryByRole('button', { name: 'Set up Nookat Engine' });

    it.each([
      ['without Colima', false],
      ['with Colima', true],
    ])(
      'offers no setup before and after the options are read %s',
      async (_, colimaInstalled) => {
        const answer = later<unknown>();
        const { backend } = openSettingsOn(
          EngineChoice.DetectedEngine,
          {
            engineOptions: () => answer.promise,
            isColimaInstalled: () => colimaInstalled,
          },
          SETUP_IS_ON_OFFER
        );
        await waitFor(() =>
          expect(backend.count('check_colima_availability')).toBe(1)
        );
        await settle();
        expect(
          screen.getByText('Checking the engines on this Mac...')
        ).toBeInTheDocument();
        expect(offeredSetup()).not.toBeInTheDocument();
        expect(screen.queryByText('VM resources')).not.toBeInTheDocument();

        await act(async () => answer.answer(usingDetectedEngine('NotSetUp')));

        expect(await option('OrbStack')).toBeChecked();
        expect(offeredSetup()).not.toBeInTheDocument();
      }
    );

    it.each([
      ['are not available', () => null],
      ['offer no choice', () => ({ ...usingDetectedEngine(), choice: null })],
      ['cannot be read', () => Promise.reject('no home directory')],
    ])('offers the setup when the options %s', async (_, engineOptions) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      openSettingsOn(
        EngineChoice.DetectedEngine,
        { engineOptions },
        SETUP_IS_ON_OFFER
      );

      await waitFor(() => expect(offeredSetup()).toBeEnabled());
    });
  });

  it('disables both options while the engine restarts', async () => {
    openSettingsOn(EngineChoice.NookatEngine);

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Restart Engine' }));

    expect(await option('Nookat Engine')).toBeDisabled();
    expect(await option('OrbStack')).toBeDisabled();
  });

  it.each([
    [
      'there is no choice yet',
      { ...usingDetectedEngine(), choice: null },
      true,
    ],
    ['no engine was detected', usingDetectedEngine('Stopped', null), true],
    ['the backend names no options', null, true],
    ['the platform has no Colima', null, false],
  ])('shows no choice when %s', async (_, options, colimaSupported) => {
    const { backend } = openSettingsOn(EngineChoice.DetectedEngine, {
      engineOptions: () => options,
      colimaSupported,
    });
    expect(await engineHeading('OrbStack')).toBeInTheDocument();
    await waitFor(() => expect(backend.count('get_engine_options')).toBe(1));
    await settle();

    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByText('Choose the engine')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Checking the engines on this Mac...')
    ).not.toBeInTheDocument();
  });

  it('keeps the rest of the page working when the engines cannot be checked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    openSettingsOn(EngineChoice.NookatEngine, {
      engineOptions: () => Promise.reject('no home directory'),
    });

    expect(
      await screen.findByText('Could not check the engines on this Mac')
    ).toBeInTheDocument();
    expect(await engineHeading('VM resources')).toBeInTheDocument();
    expect(button('Stop Engine')).toBeEnabled();
  });

  describe('with the licenses of the programs in Nookat Engine', () => {
    const LICENSES_TITLE = 'Open source licenses';
    const TERMINAL_TITLE = 'Docker in the terminal';
    const TERMINAL_SETUP: TerminalSetup = {
      nookat_engine_chosen: true,
      files: { connected: false, shell_files: [], plugins: [] },
      shell_files_to_change: [],
      docker: null,
    };
    const sectionTitles = () =>
      screen
        .getAllByRole('heading', { level: 2 })
        .map(heading => heading.textContent);

    it.each<[string, EngineChoice, Backend, EngineStatus, string, string[]]>([
      [
        'Nookat Engine is in use',
        EngineChoice.NookatEngine,
        {},
        RUNNING,
        'VM resources',
        ['Reset or remove Nookat Engine'],
      ],
      [
        'another engine is in use',
        EngineChoice.DetectedEngine,
        {},
        RUNNING,
        'OrbStack',
        ['Remove Nookat Engine'],
      ],
      [
        'Nookat Engine is not set up yet',
        EngineChoice.DetectedEngine,
        { engineOptions: () => null, isColimaInstalled: () => false },
        { Unreachable: { kind: 'NoDockerCli' } },
        'Nookat Engine',
        [],
      ],
    ])(
      'shows them last on the page when %s',
      async (
        _,
        choice,
        situation,
        status,
        titleOfTheSituation,
        removalTitles
      ) => {
        openSettingsOn(
          choice,
          {
            ...situation,
            engineLicenses: () => ENGINE_LICENSES,
            terminalSetup: TERMINAL_SETUP,
          },
          status
        );

        const section = await screen.findByRole('region', {
          name: LICENSES_TITLE,
        });
        await engineHeading(TERMINAL_TITLE);
        await engineHeading(titleOfTheSituation);

        const titles = sectionTitles();
        expect(titles.slice(titles.indexOf(TERMINAL_TITLE))).toEqual([
          TERMINAL_TITLE,
          ...removalTitles,
          LICENSES_TITLE,
        ]);
        expect(section.parentElement?.lastElementChild).toBe(section);
        expect(
          within(section).getAllByRole('button', { name: /^View license of / })
        ).toHaveLength(ENGINE_LICENSES.length);
      }
    );

    it.each([
      ['there are none', () => []],
      ['they cannot be read', () => Promise.reject('no answer')],
    ])(
      'keeps the rest of the page working when %s',
      async (_, engineLicenses) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { backend } = openSettingsOn(EngineChoice.NookatEngine, {
          engineLicenses,
        });

        expect(await engineHeading('VM resources')).toBeInTheDocument();
        await settle();

        expect(backend.count('get_engine_licenses')).toBe(1);
        expect(screen.queryByText(LICENSES_TITLE)).not.toBeInTheDocument();
        expect(screen.queryByText(/no answer/)).not.toBeInTheDocument();
        expect(button('Stop Engine')).toBeEnabled();
      }
    );

    it('shows only the loading text while the page checks the engine', async () => {
      engineStatus.isChecking = true;
      openSettingsOn(EngineChoice.NookatEngine, {
        engineLicenses: () => ENGINE_LICENSES,
      });
      await settle();

      expect(screen.getByText('Checking engine status...')).toBeInTheDocument();
      expect(screen.queryByText(LICENSES_TITLE)).not.toBeInTheDocument();
    });
  });
});
