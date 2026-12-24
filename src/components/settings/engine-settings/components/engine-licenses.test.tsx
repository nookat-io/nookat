import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_LICENSES } from '../../../../tests/engine-licenses';
import { later } from '../../../../tests/engine-setup';
import { EngineLicenses } from './engine-licenses';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

afterEach(() => {
  vi.restoreAllMocks();
  toast.error.mockClear();
});

function renderLicenses({
  list = () => ENGINE_LICENSES,
  open = async () => {},
}: { list?: () => unknown; open?: () => Promise<void> } = {}) {
  const openedUrls: string[] = [];
  const calls: string[] = [];
  mockIPC((cmd, args) => {
    calls.push(cmd);
    switch (cmd) {
      case 'get_engine_licenses':
        return list();
      case 'plugin:opener|open_url':
        openedUrls.push((args as { url: string }).url);
        return open();
      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  });
  const { container } = render(<EngineLicenses />);
  return { openedUrls, calls, container };
}

const licenseButton = (program: string) =>
  screen.findByRole('button', { name: `View license of ${program}` });

describe('EngineLicenses', () => {
  it('lists every program with its version, its license and a button', async () => {
    renderLicenses();

    expect(
      await screen.findByRole('region', { name: 'Open source licenses' })
    ).toHaveTextContent(
      'Nookat Engine is built from these open source programs. Nookat downloads them from their official releases, and each one keeps its own license.'
    );
    expect(
      screen
        .getAllByRole('button')
        .map(button => button.getAttribute('aria-label'))
    ).toEqual([
      'View license of Colima',
      'View license of Lima',
      'View license of Docker CLI',
      'View license of Docker Compose',
      'View license of Docker Buildx',
    ]);
    for (const { name, version, license } of ENGINE_LICENSES) {
      expect(screen.getByText(`${name} ${version}`)).toBeInTheDocument();
      const button = await licenseButton(name);
      expect(button).toHaveTextContent('View license');
      expect(button).toHaveAccessibleDescription(license);
    }
  });

  it.each(ENGINE_LICENSES)(
    'opens the license of $name at its version',
    async ({ name, url }) => {
      const { openedUrls } = renderLicenses();

      await userEvent.click(await licenseButton(name));

      await waitFor(() => expect(openedUrls).toEqual([url]));
      expect(toast.error).not.toHaveBeenCalled();
    }
  );

  it('opens nothing when the name of a program is clicked', async () => {
    const { calls } = renderLicenses();

    await userEvent.click(await screen.findByText('Colima 0.10.3'));

    expect(calls).toEqual(['get_engine_licenses']);
  });

  it('says why a license could not be opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderLicenses({ open: () => Promise.reject('No browser found') });

    await userEvent.click(await licenseButton('Colima'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to open https://github.com/abiosoft/colima/blob/v0.10.3/LICENSE: No browser found'
      )
    );
  });

  it('shows nothing while the list is loading', async () => {
    const answer = later<unknown>();
    const { container } = renderLicenses({ list: () => answer.promise });

    expect(container).toBeEmptyDOMElement();

    answer.answer(ENGINE_LICENSES);
    expect(await licenseButton('Colima')).toBeInTheDocument();
  });

  it('shows nothing when there are no programs', async () => {
    const { calls, container } = renderLicenses({ list: () => [] });

    await waitFor(() => expect(calls).toEqual(['get_engine_licenses']));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(container).toBeEmptyDOMElement();
  });

  it('reports a failed list only to the console', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const { container } = renderLicenses({
      list: () => Promise.reject('no answer'),
    });

    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to list the licenses of Nookat Engine:',
        'no answer'
      )
    );
    expect(container).toBeEmptyDOMElement();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
