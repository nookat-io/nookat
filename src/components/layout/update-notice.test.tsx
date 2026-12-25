import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdaterProvider } from '../../lib/updater-provider';
import { AppConfig, Language, Theme } from '../../types/config';
import { GeneralSettings } from '../settings/general-settings';
import { UpdateNotice } from './update-notice';

const updater = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock('@tauri-apps/plugin-updater', () => updater);

const opener = vi.hoisted(() => ({ openUrl: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => opener);

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));

const MEGABYTE = 1024 * 1024;
const RELEASE_PAGE = 'https://github.com/nookat-io/nookat/releases/tag/v1.2.3';

const config: AppConfig = {
  theme: Theme.Dark,
  language: Language.English,
  telemetry: { send_anonymous_usage_data: false, error_reporting: false },
  startup: {
    start_on_system_startup: false,
    minimize_to_tray: true,
    check_for_updates: false,
    auto_update_settings: false,
  },
  sidebar_collapsed: false,
  engine: {
    choice: null,
    docker_context_before_nookat: null,
    setup_unfinished: false,
  },
};

function controlledUpdate(version = '1.2.3') {
  let report!: (event: DownloadEvent) => void;
  let fail!: (reason: string) => void;
  const downloadAndInstall = vi.fn(
    (onEvent: (event: DownloadEvent) => void) => {
      report = onEvent;
      return new Promise<void>((_, reject) => {
        fail = reject;
      });
    }
  );
  return {
    update: { version, downloadAndInstall } as unknown as Update,
    downloadAndInstall,
    report: (event: DownloadEvent) => act(async () => report(event)),
    fail: (reason: string) => act(async () => fail(reason)),
  };
}

function renderNoticeAndSettings() {
  const { unmount } = render(
    <MemoryRouter>
      <UpdaterProvider>
        <aside>
          <UpdateNotice collapsed={false} />
        </aside>
        <main>
          <GeneralSettings />
        </main>
      </UpdaterProvider>
    </MemoryRouter>
  );
  return { unmount };
}

const notice = () => within(screen.getByRole('complementary'));
const settings = () => within(screen.getByRole('main'));

async function findUpdateWithCheckNow(update: Update) {
  updater.check.mockResolvedValue(update);
  const user = userEvent.setup();
  const view = renderNoticeAndSettings();
  await user.click(await screen.findByRole('button', { name: 'Check Now' }));
  await settings().findByText(`Nookat ${update.version} is available`);
  await screen.findByRole('button', { name: 'Check Now' });
  return { user, ...view };
}

function expectWholeNotice(version = '1.2.3') {
  expect(notice().getByText(`Nookat ${version} is available`)).toBeVisible();
  expect(
    notice().getByText('Nookat restarts to finish the update')
  ).toBeVisible();
  expect(
    notice().getByRole('button', { name: 'Install Update' })
  ).toBeEnabled();
  expect(notice().getByRole('button', { name: "What's new" })).toBeEnabled();
  expect(
    notice().getByRole('button', { name: 'Hide this update' })
  ).toBeEnabled();
}

const expectNoNotice = () =>
  expect(screen.getByRole('complementary')).toBeEmptyDOMElement();

describe('UpdateNotice', () => {
  beforeEach(() => {
    localStorage.clear();
    updater.check.mockReset();
    opener.openUrl.mockReset();
    toast.success.mockClear();
    toast.info.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockIPC(cmd => {
      switch (cmd) {
        case 'get_config':
          return config;
        case 'update_last_update_check':
          return null;
        case 'plugin:autostart|is_enabled':
          return false;
        default:
          throw new Error(`Unexpected command ${cmd}`);
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows nothing before a check has found an update', async () => {
    renderNoticeAndSettings();
    await screen.findByRole('button', { name: 'Check Now' });

    expectNoNotice();
  });

  it('shows an update found by Check Now while automatic checks are off', async () => {
    await findUpdateWithCheckNow(controlledUpdate().update);

    expectWholeNotice();
    expect(toast.success).toHaveBeenCalledWith('Update available: v1.2.3');
  });

  it('starts one download and shows the same progress as the settings', async () => {
    const { update, downloadAndInstall, report } = controlledUpdate();
    const { user } = await findUpdateWithCheckNow(update);

    await user.click(notice().getByRole('button', { name: 'Install Update' }));
    await report({
      event: 'Started',
      data: { contentLength: 8 * MEGABYTE },
    });
    await report({ event: 'Progress', data: { chunkLength: 2 * MEGABYTE } });

    for (const place of [notice(), settings()]) {
      expect(place.getByText('2 MB of 8 MB')).toBeVisible();
      expect(place.getByRole('progressbar')).toBeInTheDocument();
      expect(
        place.getByRole('button', { name: 'Downloading...' })
      ).toBeDisabled();
    }
    expect(
      notice().queryByRole('button', { name: 'Hide this update' })
    ).not.toBeInTheDocument();

    await report({ event: 'Finished' });

    for (const place of [notice(), settings()]) {
      expect(place.getByText('Installing the update...')).toBeVisible();
      expect(
        place.getByRole('button', { name: 'Installing...' })
      ).toBeDisabled();
    }
    expect(
      notice().queryByRole('button', { name: 'Hide this update' })
    ).not.toBeInTheDocument();
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
  });

  it('offers the update again after the download failed', async () => {
    const { update, report, fail } = controlledUpdate();
    const { user } = await findUpdateWithCheckNow(update);
    await user.click(notice().getByRole('button', { name: 'Install Update' }));
    await report({
      event: 'Started',
      data: { contentLength: 8 * MEGABYTE },
    });

    await fail('connection lost');

    expectWholeNotice();
    expect(toast.error).toHaveBeenCalledWith('connection lost');
  });

  it('keeps a hidden version hidden after a restart while the settings offer it, and shows a newer one', async () => {
    const { user, unmount } = await findUpdateWithCheckNow(
      controlledUpdate().update
    );
    await user.click(
      notice().getByRole('button', { name: 'Hide this update' })
    );
    expectNoNotice();
    unmount();

    const restarted = await findUpdateWithCheckNow(controlledUpdate().update);
    expectNoNotice();
    expect(
      settings().getByRole('button', { name: 'Install Update' })
    ).toBeEnabled();
    restarted.unmount();

    await findUpdateWithCheckNow(controlledUpdate('1.2.4').update);
    expectWholeNotice('1.2.4');
  });

  it('opens the release page of the version', async () => {
    opener.openUrl.mockResolvedValue(undefined);
    const { user } = await findUpdateWithCheckNow(controlledUpdate().update);

    await user.click(notice().getByRole('button', { name: "What's new" }));

    expect(opener.openUrl).toHaveBeenCalledWith(RELEASE_PAGE);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says why the release page could not be opened', async () => {
    opener.openUrl.mockRejectedValue('no browser');
    const { user } = await findUpdateWithCheckNow(controlledUpdate().update);

    await user.click(notice().getByRole('button', { name: "What's new" }));

    expect(toast.error).toHaveBeenCalledWith(
      `Failed to open ${RELEASE_PAGE}: no browser`
    );
  });

  it('shows the update and still hides it for this run when the storage is blocked', async () => {
    const refuse = () => {
      throw new DOMException('Access denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    const { user } = await findUpdateWithCheckNow(controlledUpdate().update);
    expectWholeNotice();

    await user.click(
      notice().getByRole('button', { name: 'Hide this update' })
    );

    expectNoNotice();
  });

  it('shows the update when the stored version is unreadable', async () => {
    localStorage.setItem('nookat-hidden-update', '{"broken');

    await findUpdateWithCheckNow(controlledUpdate().update);

    expectWholeNotice();
  });
});
