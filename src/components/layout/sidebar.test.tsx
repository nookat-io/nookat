import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import type { Update } from '@tauri-apps/plugin-updater';
import { Profiler } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfig, Language, Theme } from '../../types/config';

const updater = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock('@tauri-apps/plugin-updater', () => updater);

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));

const availableUpdate = { version: '1.2.3' } as Update;

function savedConfig(sidebarCollapsed: boolean): AppConfig {
  return {
    theme: Theme.Dark,
    language: Language.English,
    telemetry: { send_anonymous_usage_data: false, error_reporting: false },
    startup: {
      start_on_system_startup: false,
      minimize_to_tray: true,
      check_for_updates: false,
      auto_update_settings: false,
    },
    sidebar_collapsed: sidebarCollapsed,
    engine: {
      choice: null,
      docker_context_before_nookat: null,
      setup_unfinished: false,
    },
  };
}

async function sidebarWithSavedConfig(
  config: AppConfig,
  saveSidebar: (collapsed: boolean) => Promise<null> = async () => null
) {
  const saved: boolean[] = [];
  mockIPC(async (cmd, args) => {
    switch (cmd) {
      case 'get_config':
        return config;
      case 'plugin:autostart|is_enabled':
        return config.startup.start_on_system_startup;
      case 'update_sidebar_collapsed': {
        const { sidebarCollapsed } = args as { sidebarCollapsed: boolean };
        saved.push(sidebarCollapsed);
        return saveSidebar(sidebarCollapsed);
      }
      case 'update_last_update_check':
        return null;
      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  });
  vi.resetModules();
  const [
    { Sidebar },
    { MemoryRouter, useLocation },
    { ConfigService },
    { UpdaterProvider },
  ] = await Promise.all([
    import('./sidebar'),
    import('react-router-dom'),
    import('../../lib/config'),
    import('../../lib/updater-provider'),
  ]);

  function CurrentPath() {
    const { pathname, search } = useLocation();
    return <output aria-label="path">{pathname + search}</output>;
  }

  const renderSidebar = (onCommit?: () => void) =>
    render(
      <MemoryRouter>
        <UpdaterProvider>
          <Profiler id="sidebar" onRender={() => onCommit?.()}>
            <Sidebar />
          </Profiler>
          <CurrentPath />
        </UpdaterProvider>
      </MemoryRouter>
    );
  return { renderSidebar, configService: ConfigService.getInstance(), saved };
}

const toggleButton = () =>
  screen.getByRole('button', { name: /(Expand|Collapse) sidebar/ });

function withAutomaticUpdateChecks(config: AppConfig): AppConfig {
  return {
    ...config,
    startup: { ...config.startup, check_for_updates: true },
  };
}

describe('Sidebar', () => {
  beforeEach(() => {
    updater.check.mockReset();
    toast.success.mockClear();
    localStorage.clear();
  });

  it('shows an update found by the automatic check on every page and without a toast', async () => {
    updater.check.mockResolvedValue(availableUpdate);
    const user = userEvent.setup();
    const { renderSidebar } = await sidebarWithSavedConfig(
      withAutomaticUpdateChecks(savedConfig(false))
    );
    renderSidebar();
    await screen.findByText('Nookat 1.2.3 is available');

    for (const page of [
      'Images',
      'Volumes',
      'Networks',
      'Settings',
      'Containers',
    ]) {
      await user.click(screen.getByRole('link', { name: page }));
      expect(screen.getByText('Nookat 1.2.3 is available')).toBeVisible();
    }

    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows an update as one icon button that opens the general settings when it is collapsed', async () => {
    updater.check.mockResolvedValue(availableUpdate);
    const user = userEvent.setup();
    const { renderSidebar } = await sidebarWithSavedConfig(
      withAutomaticUpdateChecks(savedConfig(true))
    );
    renderSidebar();

    const update = await screen.findByRole('button', {
      name: 'Nookat 1.2.3 is available',
    });
    expect(update).toHaveAttribute('title', 'Nookat 1.2.3 is available');
    expect(
      screen.queryByRole('button', { name: 'Install Update' })
    ).not.toBeInTheDocument();

    await user.click(update);

    expect(screen.getByLabelText('path')).toHaveTextContent(
      '/settings?tab=general'
    );
  });

  it('keeps a hidden update hidden when it is collapsed', async () => {
    updater.check.mockResolvedValue(availableUpdate);
    const user = userEvent.setup();
    const { renderSidebar } = await sidebarWithSavedConfig(
      withAutomaticUpdateChecks(savedConfig(false))
    );
    renderSidebar();
    await user.click(
      await screen.findByRole('button', { name: 'Hide this update' })
    );

    await user.click(toggleButton());

    await waitFor(() =>
      expect(toggleButton()).toHaveAccessibleName('Expand sidebar')
    );
    expect(
      screen.queryByRole('button', { name: 'Nookat 1.2.3 is available' })
    ).not.toBeInTheDocument();
  });

  it('opens collapsed when the saved config says so', async () => {
    const { renderSidebar } = await sidebarWithSavedConfig(savedConfig(true));

    renderSidebar();

    await waitFor(() =>
      expect(toggleButton()).toHaveAccessibleName('Expand sidebar')
    );
    expect(screen.queryByText('Containers')).not.toBeInTheDocument();
  });

  it('names each page link when only its icon shows, and marks the current page', async () => {
    const { renderSidebar } = await sidebarWithSavedConfig(savedConfig(true));

    renderSidebar();

    await waitFor(() =>
      expect(toggleButton()).toHaveAccessibleName('Expand sidebar')
    );
    expect(
      screen.getAllByRole('link').map(link => link.getAttribute('aria-label'))
    ).toEqual(['Containers', 'Images', 'Volumes', 'Networks', 'Settings']);
    expect(screen.getByRole('link', { name: 'Containers' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('link', { name: 'Images' })).not.toHaveAttribute(
      'aria-current'
    );
  });

  it('renders the saved state from its first commit once the config is loaded, so it does not animate shut on startup', async () => {
    const { renderSidebar, configService } = await sidebarWithSavedConfig(
      savedConfig(true)
    );
    await configService.loadConfig();
    const labelPerCommit: (string | null)[] = [];

    renderSidebar(() =>
      labelPerCommit.push(toggleButton().getAttribute('aria-label'))
    );

    expect(labelPerCommit.length).toBeGreaterThan(0);
    expect(new Set(labelPerCommit)).toEqual(new Set(['Expand sidebar']));
  });

  it('persists a toggle and shows it once the save succeeds', async () => {
    const user = userEvent.setup();
    const { renderSidebar, saved } = await sidebarWithSavedConfig(
      savedConfig(false)
    );
    renderSidebar();
    await waitFor(() => expect(screen.getByText('Containers')).toBeVisible());

    await user.click(toggleButton());

    expect(saved).toEqual([true]);
    await waitFor(() =>
      expect(toggleButton()).toHaveAccessibleName('Expand sidebar')
    );
    expect(screen.queryByText('Containers')).not.toBeInTheDocument();
  });

  it('ignores further clicks while a toggle is being saved', async () => {
    const user = userEvent.setup();
    let finishSave!: () => void;
    const { renderSidebar, saved } = await sidebarWithSavedConfig(
      savedConfig(false),
      () => new Promise(resolve => (finishSave = () => resolve(null)))
    );
    renderSidebar();
    await waitFor(() => expect(screen.getByText('Containers')).toBeVisible());

    await user.click(toggleButton());
    await user.click(toggleButton());

    expect(toggleButton()).toBeDisabled();
    expect(toggleButton()).toHaveAttribute('aria-busy', 'true');
    expect(toggleButton()).toHaveAccessibleName('Collapse sidebar');
    await act(async () => finishSave());
    expect(saved).toEqual([true]);
    expect(toggleButton()).toBeEnabled();
    expect(toggleButton()).toHaveAccessibleName('Expand sidebar');
  });

  it('follows a sidebar state saved through the config service from elsewhere in the app', async () => {
    const { renderSidebar, configService } = await sidebarWithSavedConfig(
      savedConfig(false)
    );
    renderSidebar();
    await waitFor(() => expect(screen.getByText('Containers')).toBeVisible());

    await act(() => configService.updateSidebarCollapsed(true));

    expect(toggleButton()).toHaveAccessibleName('Expand sidebar');
  });

  it('keeps the current state when the save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { renderSidebar, saved } = await sidebarWithSavedConfig(
      savedConfig(true),
      async () => {
        throw new Error('disk full');
      }
    );
    renderSidebar();
    await waitFor(() =>
      expect(toggleButton()).toHaveAccessibleName('Expand sidebar')
    );

    await user.click(toggleButton());

    expect(saved).toEqual([false]);
    await waitFor(() => expect(toggleButton()).toBeEnabled());
    expect(toggleButton()).toHaveAccessibleName('Expand sidebar');
  });
});
