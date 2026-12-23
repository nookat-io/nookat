import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ColimaInstallation } from './colima-installation';
import { BinaryInstallPlan, InstallationMethod } from '../types';

const PLAN: BinaryInstallPlan = {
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
  installed_bytes: 227_369_740,
};

interface Setup {
  method?: InstallationMethod;
  homebrewAvailable?: boolean | null;
  plan?: BinaryInstallPlan | null;
  planError?: string | null;
}

function renderInstallation({
  method = 'binary',
  homebrewAvailable = false,
  plan = PLAN,
  planError = null,
}: Setup = {}) {
  const onMethodChange = vi.fn();
  const onInstall = vi.fn();
  render(
    <ColimaInstallation
      method={method}
      onMethodChange={onMethodChange}
      homebrewAvailable={homebrewAvailable}
      binaryInstallPlan={plan}
      binaryInstallPlanError={planError}
      installationOperation="install"
      installationStep="idle"
      installationProgress={{ step: '', message: '', percentage: 0, logs: [] }}
      isInstalling={false}
      error={null}
      onInstall={onInstall}
    />
  );
  return { onMethodChange, onInstall };
}

describe('ColimaInstallation', () => {
  it('offers the binary installation with the releases it downloads', async () => {
    const user = userEvent.setup();
    const { onMethodChange } = renderInstallation({
      method: 'homebrew',
      homebrewAvailable: true,
    });

    await user.click(screen.getByText('Binary Installation'));

    expect(onMethodChange).toHaveBeenCalledWith('binary');
    expect(
      screen.getByText(
        'Downloads Colima 0.10.3, Lima 2.2.1, Docker CLI 29.10.0, Docker Compose 5.8.1 and Docker Buildx 0.39.1 from their official releases and checks each SHA-256 digest. No Homebrew needed.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Not available yet/)).not.toBeInTheDocument();
  });

  it('offers the methods as radio buttons the keyboard can choose between', async () => {
    const user = userEvent.setup();
    const { onMethodChange } = renderInstallation({
      method: 'homebrew',
      homebrewAvailable: true,
    });
    const homebrew = screen.getByRole('radio', {
      name: 'Install via Homebrew',
    });

    expect(homebrew).toBeChecked();
    expect(homebrew).toHaveAccessibleDescription(/^Recommended for most users/);
    await user.tab();
    expect(homebrew).toHaveFocus();
    await user.keyboard('{ArrowDown>}');

    await waitFor(() => expect(onMethodChange).toHaveBeenCalledWith('binary'));
    expect(
      screen.getByRole('radio', { name: 'Binary Installation' })
    ).toHaveFocus();
    await user.keyboard('{/ArrowDown}');
  });

  it('says why Homebrew cannot be chosen on a Mac without it', () => {
    renderInstallation();

    const homebrew = screen.getByRole('radio', {
      name: 'Install via Homebrew',
    });
    expect(homebrew).toBeDisabled();
    expect(homebrew).toHaveAccessibleDescription(
      /Install Homebrew first or use Binary installation method$/
    );
    expect(
      screen.getByRole('radio', { name: 'Binary Installation' })
    ).toBeChecked();
  });

  it('installs with the binary method on a Mac without Homebrew', async () => {
    const user = userEvent.setup();
    const { onInstall } = renderInstallation();

    await user.click(screen.getByRole('button', { name: 'Install Colima' }));

    expect(onInstall).toHaveBeenCalledOnce();
  });

  it('says where the binaries go, how much they take and which of them the PATH brings to a terminal', () => {
    renderInstallation();

    expect(
      screen.getByText(
        'Colima 0.10.3, Lima 2.2.1, Docker CLI 29.10.0, Docker Compose 5.8.1 and Docker Buildx 0.39.1 into /Users/me/.nookat/engine. Downloads 162 MB and takes 228 MB of disk space. To use colima, limactl and docker in a terminal too, add /Users/me/.nookat/engine/bin to your PATH. This does not make Docker Compose and Docker Buildx available there.'
      )
    ).toBeInTheDocument();
  });

  it('waits for the backend to describe the binary installation before installing', () => {
    renderInstallation({ plan: null });

    expect(screen.getByText('Checking availability...')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx into a folder that Nookat owns in your home directory.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Install Colima' })
    ).toBeDisabled();
  });

  it('explains why the binary installation is unavailable', async () => {
    const user = userEvent.setup();
    const { onMethodChange } = renderInstallation({
      method: 'homebrew',
      homebrewAvailable: true,
      plan: null,
      planError: 'Failed to read host hardware with sysctl',
    });

    await user.click(screen.getByText('Binary Installation'));

    expect(onMethodChange).not.toHaveBeenCalled();
    expect(
      screen.getByText('Failed to read host hardware with sysctl')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Downloads Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx from their official releases. No Homebrew needed.'
      )
    ).toBeInTheDocument();
  });
});
