import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { emit } from '@tauri-apps/api/event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { EngineProvider } from '../../lib/engine-provider';
import { recordCommands } from '../../tests/containers';
import {
  announceSetup,
  ENGINE_PROGRAMS_PLAN,
  engineSetup,
} from '../../tests/engine-setup';
import { EngineChoice } from '../../types/config';
import { EngineState } from '../../types/engine-state';
import { EngineStatus, EngineTimeline } from '../../types/engine-status';
import { Header } from '../layout/header';
import { EngineGate } from './engine-gate';

vi.mock('../ui/theme-toggle', () => ({ ThemeToggle: () => null }));

const NEVER_REACHED: EngineTimeline = {
  status_since: '2026-12-07T10:42:00Z',
  last_reachable_at: null,
};

const COLIMA_STOPPED: EngineStatus = {
  Unreachable: {
    kind: 'ColimaNotRunning',
    choice: EngineChoice.DetectedEngine,
    profile: 'default',
    vm: 'Stopped',
  },
};

const NOOKAT_ENGINE_STOPPED: EngineStatus = {
  Unreachable: {
    kind: 'ColimaNotRunning',
    choice: EngineChoice.NookatEngine,
    profile: 'nookat',
    vm: 'Stopped',
  },
};

const COLIMA_DOES_NOT_ANSWER: EngineStatus = {
  Unreachable: {
    kind: 'Endpoint',
    engine: 'Colima',
    endpoint: 'unix:///Users/me/.colima/default/docker.sock',
    failure: { kind: 'NoAnswer' },
  },
};

const BOOTING = {
  step: 'Booting the VM',
  message: 'Colima is starting its Linux VM',
  percentage: 40,
  logs: [],
};

function snapshot(
  status: EngineStatus,
  timeline: EngineTimeline = NEVER_REACHED
): EngineState {
  return {
    containers: {},
    images: {},
    volumes: {},
    networks: {},
    engine_status: status,
    engine_timeline: timeline,
    version: 1,
    last_updated: '2026-12-07T10:42:00Z',
  };
}

function mockBackend(
  reported: EngineStatus | (() => EngineStatus),
  { timeline = NEVER_REACHED }: { timeline?: EngineTimeline } = {}
) {
  const status = typeof reported === 'function' ? reported : () => reported;
  return recordCommands(
    {
      engine_status: status,
      start_engine_state_monitoring: () => null,
      get_engine_state: () => snapshot(status(), timeline),
      is_colima_supported: () => true,
      operating_system: () => 'macos',
      check_colima_availability: () => true,
      get_binary_install_plan: () => ENGINE_PROGRAMS_PLAN,
      get_engine_setup: () => null,
      set_up_nookat_engine: () => engineSetup(),
      get_docker_info: () => null,
      get_connected_engine: () => null,
      get_colima_vm: () => Promise.reject('Not needed by the engine screen'),
      start_colima_vm_command: () => null,
    },
    { shouldMockEvents: true }
  );
}

function renderApp() {
  return render(
    <MemoryRouter>
      <EngineProvider>
        <Header />
        <EngineGate>
          <p>Containers page</p>
        </EngineGate>
      </EngineProvider>
    </MemoryRouter>
  );
}

const engineStatusRegion = () =>
  screen.getByRole('status', { name: /^Engine/ });

describe('EngineGate', () => {
  it('shows the page while the engine runs', async () => {
    mockBackend({ Running: 'Docker' });

    renderApp();

    expect(await screen.findByText('Containers page')).toBeInTheDocument();
    expect(engineStatusRegion()).toHaveTextContent('Running');
  });

  it.each(['NoDockerCli', 'NoEngine'] as const)(
    'offers one button to set up Nookat Engine on a Mac without an engine and does not call it an error (%s)',
    async kind => {
      mockBackend({ Unreachable: { kind } });

      renderApp();

      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'Set up Nookat Engine',
        })
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/Lima 2\.3\.2.* into \/Users\/me/)
      ).toBeInTheDocument();
      expect(screen.queryByText('Containers page')).not.toBeInTheDocument();
      expect(screen.queryByText(/error/i)).not.toBeInTheDocument();
      expect(engineStatusRegion()).toHaveTextContent('Not set up');
      expect(engineStatusRegion()).toHaveAccessibleName(
        /Install and start Nookat Engine to run containers\./
      );
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    }
  );

  it('names an engine that does not answer on the setup screen', async () => {
    mockBackend({
      Unreachable: {
        kind: 'UnchosenEndpoint',
        engine: 'Docker Desktop',
        endpoint: 'unix:///Users/me/.docker/run/docker.sock',
        failure: { kind: 'NothingThere' },
      },
    });

    renderApp();

    expect(
      await screen.findByText(
        'Docker Desktop is not running. Nookat connects to it by itself as soon as it answers.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('unix:///Users/me/.docker/run/docker.sock')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    ).toBeEnabled();
  });

  it('goes from one click through the steps to the open page', async () => {
    const user = userEvent.setup();
    const current: { status: EngineStatus } = {
      status: { Unreachable: { kind: 'NoDockerCli' } },
    };
    const sent = mockBackend(() => current.status);
    const count = (cmd: string) => sent.filter(sent => sent.cmd === cmd).length;
    renderApp();
    const otherEngines =
      'Already use Docker Desktop or OrbStack? Start it, and Nookat connects to it by itself.';
    expect(await screen.findByText(otherEngines)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();

    await user.click(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    );

    expect(count('set_up_nookat_engine')).toBe(1);
    expect(screen.queryByText(otherEngines)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Retry' })
    ).not.toBeInTheDocument();

    await announceSetup({ step: 'DownloadImage' });
    expect(screen.getByText(/^About 330 MB\./)).toBeInTheDocument();
    await announceSetup({ step: 'StartVm' });

    const checksBeforeTheEnd = count('engine_status');
    current.status = { Running: 'Docker' };
    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(await screen.findByText('Containers page')).toBeInTheDocument();
    expect(count('engine_status')).toBe(checksBeforeTheEnd + 1);
  });

  it('starts a stopped Colima from the screen and shows its progress', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const sent = mockBackend(COLIMA_STOPPED);

    renderApp();

    expect(
      await screen.findByRole('heading', { name: 'Colima is stopped' })
    ).toBeInTheDocument();
    expect(engineStatusRegion()).toHaveAccessibleName(
      /Start Colima to see your containers\./
    );

    await user.click(screen.getByRole('button', { name: 'Start Colima' }));
    await emit('vm-startup-progress', {
      step: 'Booting the VM',
      message: 'Colima is starting its Linux VM',
      percentage: 40,
      logs: [],
    });

    expect(sent.map(({ cmd }) => cmd)).toContain('start_colima_vm_command');
    expect(await screen.findByText('Booting the VM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Starting...' })).toBeDisabled();
  });

  it('starts a stopped Nookat Engine from the screen without naming Colima', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const sent = mockBackend(NOOKAT_ENGINE_STOPPED);

    const { container } = renderApp();

    expect(
      await screen.findByRole('heading', { name: 'Nookat Engine is stopped' })
    ).toBeInTheDocument();
    expect(engineStatusRegion()).toHaveAccessibleName(
      /Start Nookat Engine to see your containers\./
    );
    expect(container).not.toHaveTextContent(/colima/i);

    await user.click(
      screen.getByRole('button', { name: 'Start Nookat Engine' })
    );

    expect(sent.map(({ cmd }) => cmd)).toContain('start_colima_vm_command');
    expect(
      await screen.findByText('Preparing the virtual machine')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Starting...' })).toBeDisabled();
    expect(container).not.toHaveTextContent(/colima/i);
  });

  it('keeps showing the start of Colima while its virtual machine runs and Docker does not answer yet', async () => {
    const user = userEvent.setup();
    let status: EngineStatus = COLIMA_STOPPED;
    mockBackend(() => status);
    renderApp();

    await user.click(
      await screen.findByRole('button', { name: 'Start Colima' })
    );
    await emit('vm-startup-progress', BOOTING);
    status = COLIMA_DOES_NOT_ANSWER;
    await emit('engine_state_update', { ...snapshot(status), version: 2 });

    expect(await screen.findByText('Booting the VM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Starting...' })).toBeDisabled();
    expect(
      screen.getByRole('heading', { name: 'Colima is stopped' })
    ).toBeInTheDocument();
  });

  it('keeps the reason of a failed start of Colima until the user retries', async () => {
    const user = userEvent.setup();
    let status: EngineStatus = COLIMA_STOPPED;
    mockBackend(() => status);
    renderApp();

    await user.click(
      await screen.findByRole('button', { name: 'Start Colima' })
    );
    await emit('vm-startup-progress', BOOTING);
    status = COLIMA_DOES_NOT_ANSWER;
    await emit('engine_state_update', { ...snapshot(status), version: 2 });
    await emit('vm-startup-error', 'Docker did not start in the VM');

    expect(
      await screen.findByText(/Docker did not start in the VM/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /retry|try again/i }));

    expect(
      await screen.findByRole('heading', { name: 'Colima does not answer' })
    ).toBeInTheDocument();
  });

  it('explains why another engine is unreachable, since when, and retries', async () => {
    const user = userEvent.setup();
    const sent = mockBackend(
      {
        Unreachable: {
          kind: 'Endpoint',
          engine: 'Docker Desktop',
          endpoint: 'unix:///Users/me/.docker/run/docker.sock',
          failure: { kind: 'NothingThere' },
        },
      },
      {
        timeline: {
          status_since: '2026-12-07T10:42:00Z',
          last_reachable_at: '2026-12-07T10:40:00Z',
        },
      }
    );

    renderApp();

    const screenSection = (
      await screen.findByRole('heading', {
        name: 'Docker Desktop is not running',
      })
    ).closest('section') as HTMLElement;
    expect(
      within(screenSection).getByText('Nothing is listening at this address.')
    ).toBeInTheDocument();
    expect(
      within(screenSection).getByText(
        'unix:///Users/me/.docker/run/docker.sock'
      )
    ).toBeInTheDocument();
    expect(
      within(screenSection).getByText('Start Docker Desktop, then retry.')
    ).toBeInTheDocument();
    expect(
      within(screenSection).getByText(/^Not running since .+, last reached .+$/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Engine settings' })
    ).toHaveAttribute('href', '/settings?tab=engine');

    const checksBeforeRetry = sent.filter(
      ({ cmd }) => cmd === 'engine_status'
    ).length;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      sent.filter(({ cmd }) => cmd === 'engine_status').length
    ).toBeGreaterThan(checksBeforeRetry);
  });
});
