import { act, fireEvent, render, screen } from '@testing-library/react';
import { mockIPC } from '@tauri-apps/api/mocks';
import type { Update } from '@tauri-apps/plugin-updater';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfig, Language, StartupSettings, Theme } from '../types/config';

const updater = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock('@tauri-apps/plugin-updater', () => updater);

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));

const HOUR_MS = 60 * 60 * 1000;
const NOW = new Date('2026-11-23T12:00:00Z');

const availableUpdate = {
  version: '1.2.3',
  date: '2026-11-01',
  body: 'Release notes',
} as Update;

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * HOUR_MS).toISOString();
}

function configWithLastCheck(
  lastUpdateCheck: string | undefined,
  checksAutomatically = true
): AppConfig {
  return {
    theme: Theme.Dark,
    language: Language.English,
    telemetry: { send_anonymous_usage_data: false, error_reporting: false },
    startup: {
      start_on_system_startup: false,
      minimize_to_tray: true,
      check_for_updates: checksAutomatically,
      auto_update_settings: false,
      last_update_check: lastUpdateCheck,
    },
    sidebar_collapsed: false,
    engine: {
      choice: null,
      docker_context_before_nookat: null,
      setup_unfinished: false,
    },
  };
}

function mockBackend(
  lastUpdateCheck: string | undefined,
  { checksAutomatically = true } = {}
) {
  let config = configWithLastCheck(lastUpdateCheck, checksAutomatically);
  const lastCheckRecords = vi.fn();
  mockIPC((cmd, args) => {
    switch (cmd) {
      case 'get_config':
        return config;
      case 'update_last_update_check':
        lastCheckRecords();
        config = {
          ...config,
          startup: {
            ...config.startup,
            last_update_check: new Date().toISOString(),
          },
        };
        return null;
      case 'update_startup_settings': {
        const { settings } = args as { settings: StartupSettings };
        config = { ...config, startup: settings };
        return null;
      }
      case 'update_sidebar_collapsed':
        return null;
      case 'plugin:autostart|is_enabled':
        return false;
      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  });
  return { lastCheckRecords };
}

async function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

const passHours = (hours: number) =>
  act(() => vi.advanceTimersByTimeAsync(hours * HOUR_MS));

async function renderProvider({ reactStrictMode = false } = {}) {
  vi.resetModules();
  const { UpdaterProvider } = await import('./updater-provider');
  const { useUpdater } = await import('../hooks/use-updater');
  const { ConfigService } = await import('./config');

  function FoundUpdate() {
    const { currentUpdate, checkForUpdates, downloadAndInstall } = useUpdater();
    return (
      <>
        <p>{currentUpdate ? currentUpdate.version : 'No update'}</p>
        <button onClick={checkForUpdates}>Check Now</button>
        <button onClick={downloadAndInstall}>Install Update</button>
      </>
    );
  }

  render(
    <UpdaterProvider>
      <FoundUpdate />
    </UpdaterProvider>,
    { reactStrictMode }
  );
  await settle();

  return {
    collapseSidebar: () =>
      act(() => ConfigService.getInstance().updateSidebarCollapsed(true)),
    switchAutomaticChecksOn: () =>
      act(async () => {
        const configService = ConfigService.getInstance();
        const { startup } = await configService.loadConfig();
        await configService.updateStartupSettings({
          ...startup,
          check_for_updates: true,
        });
      }),
  };
}

async function renderProviderAroundRoutes() {
  vi.resetModules();
  const { UpdaterProvider } = await import('./updater-provider');
  const { useUpdater } = await import('../hooks/use-updater');
  window.history.pushState({}, '', '/');

  function CheckNow() {
    const { checkForUpdates } = useUpdater();
    return <button onClick={() => void checkForUpdates()}>Check Now</button>;
  }

  render(
    <BrowserRouter>
      <UpdaterProvider>
        <CheckNow />
        <Link to="/images">Images</Link>
        <Routes>
          <Route path="/" element={<p>Containers page</p>} />
          <Route path="/images" element={<p>Images page</p>} />
        </Routes>
      </UpdaterProvider>
    </BrowserRouter>
  );
  await settle();
}

describe('UpdaterProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    updater.check.mockReset();
    toast.success.mockClear();
    toast.info.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('checks for updates once at startup even when the last check was a minute ago', async () => {
    updater.check.mockResolvedValue(null);
    const { lastCheckRecords } = mockBackend(hoursAgo(1 / 60));

    await renderProvider();

    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(lastCheckRecords).toHaveBeenCalledTimes(1);
  });

  it('checks only once at startup under StrictMode', async () => {
    updater.check.mockResolvedValue(null);
    mockBackend(hoursAgo(1 / 60));

    await renderProvider({ reactStrictMode: true });

    expect(updater.check).toHaveBeenCalledTimes(1);
  });

  it('checks for updates at startup when it has never checked', async () => {
    updater.check.mockResolvedValue(null);
    mockBackend(undefined);

    await renderProvider();

    expect(updater.check).toHaveBeenCalledTimes(1);
  });

  it('checks again four hours after its own successful check and not before', async () => {
    updater.check.mockResolvedValue(null);
    const { lastCheckRecords } = mockBackend(undefined);

    await renderProvider();
    await passHours(4 - 1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(2);
    expect(lastCheckRecords).toHaveBeenCalledTimes(2);
  });

  it('counts the four hours from Check Now when that was the last successful check', async () => {
    updater.check.mockResolvedValue(null);
    mockBackend(undefined);

    await renderProvider();
    await passHours(3);
    await click('Check Now');
    expect(updater.check).toHaveBeenCalledTimes(2);

    await passHours(4 - 1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(2);

    await passHours(1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(3);
  });

  it('offers an update found by automatic checks without a toast', async () => {
    updater.check.mockResolvedValue(availableUpdate);
    mockBackend(hoursAgo(25));

    await renderProvider();
    await passHours(4);

    expect(updater.check).toHaveBeenCalledTimes(2);
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
  });

  it('does not check on its own while an update is being installed', async () => {
    updater.check.mockResolvedValue({
      ...availableUpdate,
      downloadAndInstall: () => new Promise(() => {}),
    });
    mockBackend(undefined);

    await renderProvider();
    await click('Install Update');
    await passHours(5);

    expect(updater.check).toHaveBeenCalledTimes(1);
  });

  it('waits for four hours since the last check when automatic checks are switched on later', async () => {
    updater.check.mockResolvedValue(null);
    mockBackend(hoursAgo(1), { checksAutomatically: false });

    const { switchAutomaticChecksOn } = await renderProvider();
    await switchAutomaticChecksOn();
    await passHours(3 - 1 / 60);
    expect(updater.check).not.toHaveBeenCalled();

    await passHours(1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(1);
  });

  it('retries a failed automatic check an hour later without telling the user', async () => {
    updater.check
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(null);
    const { lastCheckRecords } = mockBackend(hoursAgo(25));

    await renderProvider();
    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByText('No update')).toBeInTheDocument();
    expect(lastCheckRecords).not.toHaveBeenCalled();

    await passHours(59 / 60);
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(2);
    expect(toast.error).not.toHaveBeenCalled();
    expect(lastCheckRecords).toHaveBeenCalledTimes(1);
  });

  it('retries a failed automatic check an hour after the failure when the config changes in between', async () => {
    updater.check
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(null);
    mockBackend(hoursAgo(25));

    const { collapseSidebar } = await renderProvider();
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(59 / 60);
    await collapseSidebar();
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(1 / 60);
    expect(updater.check).toHaveBeenCalledTimes(2);
  });

  it('checks again four hours after its successful check when the config changes in between', async () => {
    updater.check.mockResolvedValue(null);
    mockBackend(hoursAgo(25));

    const { collapseSidebar } = await renderProvider();
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(3.5);
    await collapseSidebar();
    expect(updater.check).toHaveBeenCalledTimes(1);

    await passHours(0.5);
    expect(updater.check).toHaveBeenCalledTimes(2);
  });

  it('checks only on demand when automatic checks are off', async () => {
    updater.check.mockResolvedValue(availableUpdate);
    mockBackend(undefined, { checksAutomatically: false });

    await renderProvider();
    await passHours(24);
    expect(updater.check).not.toHaveBeenCalled();

    await click('Check Now');
    await passHours(24);

    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Update available: v1.2.3');
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
  });

  it('navigates while the update check has not answered yet', async () => {
    updater.check.mockReturnValue(new Promise(() => {}));
    mockBackend(undefined);

    await renderProviderAroundRoutes();
    expect(updater.check).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('link', { name: 'Images' }));
    await settle();

    expect(screen.getByText('Images page')).toBeInTheDocument();
  });

  it('navigates while a manual update check has not answered yet', async () => {
    updater.check.mockReturnValue(new Promise(() => {}));
    mockBackend(hoursAgo(1), { checksAutomatically: false });

    await renderProviderAroundRoutes();
    expect(updater.check).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Check Now' }));
    await settle();
    expect(updater.check).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('link', { name: 'Images' }));
    await settle();

    expect(screen.getByText('Images page')).toBeInTheDocument();
  });
});
