import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { emit } from '@tauri-apps/api/event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { EngineProvider } from '../../lib/engine-provider';
import { recordCommands } from '../../tests/containers';
import { EngineState } from '../../types/engine-state';
import { EngineStatus, EngineTimeline } from '../../types/engine-status';
import { Header } from '../layout/header';
import { EngineGate } from './engine-gate';

vi.mock('../ui/theme-toggle', () => ({ ThemeToggle: () => null }));

const NEVER_REACHED: EngineTimeline = {
  status_since: '2026-12-07T10:42:00Z',
  last_reachable_at: null,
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
  status: EngineStatus,
  {
    colimaManaged = true,
    colimaInstalled = true,
    timeline = NEVER_REACHED,
  }: {
    colimaManaged?: boolean;
    colimaInstalled?: boolean;
    timeline?: EngineTimeline;
  } = {}
) {
  return recordCommands(
    {
      engine_status: () => status,
      start_engine_state_monitoring: () => null,
      get_engine_state: () => snapshot(status, timeline),
      is_colima_supported: () => colimaManaged,
      operating_system: () => (colimaManaged ? 'macos' : 'linux'),
      check_homebrew_availability: () => true,
      check_colima_availability: () => colimaInstalled,
      get_binary_install_plan: () => ({
        components: [],
        install_dir: '/Users/me/.nookat/engine',
        bin_dir: '/Users/me/.nookat/engine/bin',
        download_bytes: 0,
        installed_bytes: 0,
      }),
      get_docker_info: () => null,
      get_connected_engine: () => null,
      get_colima_vm: () => Promise.reject('Not needed by the engine screen'),
      install_colima_command: () => null,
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

  it('offers to install Colima on a Mac without an engine and does not call it an error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const sent = mockBackend(
      { Unreachable: { kind: 'NoDockerCli' } },
      { colimaInstalled: false }
    );

    renderApp();

    expect(
      await screen.findByRole('heading', { name: 'Set up a container engine' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Containers page')).not.toBeInTheDocument();
    expect(screen.queryByText(/error/i)).not.toBeInTheDocument();
    expect(engineStatusRegion()).toHaveTextContent('Not set up');

    await user.click(
      await screen.findByRole('button', { name: /Install Colima/ })
    );

    expect(sent).toContainEqual({
      cmd: 'install_colima_command',
      args: { method: 'Homebrew' },
    });
  });

  it.each(['NoDockerCli', 'NoEngine'] as const)(
    'says what Colima is only once on the setup screen (%s)',
    async kind => {
      mockBackend({ Unreachable: { kind } }, { colimaInstalled: false });

      renderApp();

      await screen.findByRole('heading', { name: 'Set up a container engine' });
      expect(
        await screen.findAllByText(/a free engine that runs Docker/)
      ).toHaveLength(1);
    }
  );

  it('starts a stopped Colima from the screen and shows its progress', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const sent = mockBackend({
      Unreachable: {
        kind: 'ColimaNotRunning',
        profile: 'default',
        vm: 'Stopped',
      },
    });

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
