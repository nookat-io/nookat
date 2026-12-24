import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EngineChoice } from '../../../../types/config';
import { VmResources } from './vm-resources';
import {
  ColimaPerformanceWarning,
  ColimaProfileStatus,
  ColimaVm,
  ColimaVmSettingsChanges,
} from '../types';

function colimaVm(
  status: ColimaProfileStatus,
  warnings: ColimaPerformanceWarning[] = []
): ColimaVm {
  return {
    profile: {
      choice: EngineChoice.DetectedEngine,
      name: 'default',
      status,
      settings: {
        cpus: 2,
        memory_gib: 4,
        disk_gib: 60,
        architecture: 'aarch64',
        vm_type: 'vz',
        rosetta: false,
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
    warnings,
    docker_context: null,
  };
}

function renderResources({
  vm = colimaVm('Stopped'),
  changes = {},
  isEngineRunning = false,
  isBusy = false,
}: {
  vm?: ColimaVm;
  changes?: ColimaVmSettingsChanges;
  isEngineRunning?: boolean;
  isBusy?: boolean;
} = {}) {
  const onChangeSetting = vi.fn();
  const onRestartEngine = vi.fn();
  render(
    <VmResources
      vm={vm}
      changes={changes}
      onChangeSetting={onChangeSetting}
      isEngineRunning={isEngineRunning}
      isBusy={isBusy}
      onRestartEngine={onRestartEngine}
    />
  );
  return { onChangeSetting, onRestartEngine };
}

describe('VmResources', () => {
  it('labels every resource control, including the architecture picker', () => {
    renderResources();

    expect(screen.getByLabelText('CPU cores')).toHaveValue(2);
    expect(screen.getByLabelText('Memory (GB)')).toHaveValue(4);
    expect(screen.getByLabelText('Disk (GB)')).toHaveValue(60);
    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toHaveTextContent('ARM64');
    expect(
      screen.getByRole('switch', {
        name: 'Propagate file changes (hot reload)',
      })
    ).not.toBeChecked();
  });

  it('describes each control with its limits', () => {
    renderResources();

    expect(screen.getByLabelText('CPU cores')).toHaveAccessibleDescription(
      'Up to 12 on this Mac'
    );
    expect(screen.getByLabelText('Memory (GB)')).toHaveAccessibleDescription(
      'Up to 36 GB on this Mac'
    );
    expect(screen.getByLabelText('Disk (GB)')).toHaveAccessibleDescription(
      'Can grow from 60 GB, but not shrink'
    );
    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toHaveAccessibleDescription('Set when the profile was created');
  });

  it('asks for the minimum disk of a profile that does not exist yet', () => {
    renderResources({ vm: colimaVm('Missing') });

    expect(screen.getByLabelText('Disk (GB)')).toHaveAccessibleDescription(
      'At least 20 GB'
    );
    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toHaveAccessibleDescription('Fixed once the profile exists');
  });

  const vmNamedNookat = (
    choice: EngineChoice,
    status: ColimaProfileStatus
  ): ColimaVm => {
    const vm = colimaVm(status);
    return { ...vm, profile: { ...vm.profile, choice, name: 'nookat' } };
  };

  it.each([
    [
      'Running',
      'Nookat Engine is running. Changes apply when the engine restarts.',
      'Set when the virtual machine was created',
    ],
    [
      'Missing',
      'Nookat Engine has no virtual machine yet. Start the engine to create it with these resources.',
      'Fixed once the virtual machine exists',
    ],
    [
      'Stopped',
      'Nookat Engine is stopped. Changes apply when the engine starts.',
      'Set when the virtual machine was created',
    ],
  ] as const)(
    'describes the virtual machine of Nookat Engine without naming Colima (%s)',
    (status, description, architecture) => {
      renderResources({
        vm: vmNamedNookat(EngineChoice.NookatEngine, status),
        isEngineRunning: status === 'Running',
      });

      expect(screen.getByText(description)).toBeInTheDocument();
      expect(
        screen.getByRole('combobox', { name: 'Architecture' })
      ).toHaveAccessibleDescription(architecture);
      expect(document.body).not.toHaveTextContent(/colima/i);
    }
  );

  it.each([
    [
      'Running',
      'Colima profile "nookat" is running. Changes apply when the engine restarts.',
      'Set when the profile was created',
    ],
    [
      'Missing',
      'Colima profile "nookat" does not exist yet. Start the engine to create it with these resources.',
      'Fixed once the profile exists',
    ],
    [
      'Stopped',
      'Colima profile "nookat" is stopped. Changes apply when the engine starts.',
      'Set when the profile was created',
    ],
  ] as const)(
    'describes a Colima profile of the user that is called nookat as Colima (%s)',
    (status, description, architecture) => {
      renderResources({
        vm: vmNamedNookat(EngineChoice.DetectedEngine, status),
        isEngineRunning: status === 'Running',
      });

      expect(screen.getByText(description)).toBeInTheDocument();
      expect(
        screen.getByRole('combobox', { name: 'Architecture' })
      ).toHaveAccessibleDescription(architecture);
    }
  );

  it('shows the values the user changed on top of the profile', () => {
    renderResources({ changes: { cpus: 6, mount_inotify: true } });

    expect(screen.getByLabelText('CPU cores')).toHaveValue(6);
    expect(screen.getByLabelText('Memory (GB)')).toHaveValue(4);
    expect(
      screen.getByRole('switch', {
        name: 'Propagate file changes (hot reload)',
      })
    ).toBeChecked();
  });

  it('turns hot reload on through the change setter', async () => {
    const user = userEvent.setup();
    const { onChangeSetting } = renderResources();

    await user.click(
      screen.getByRole('switch', {
        name: 'Propagate file changes (hot reload)',
      })
    );

    expect(onChangeSetting).toHaveBeenCalledWith('mount_inotify', true);
  });

  it('keeps the architecture of an existing profile, because Colima fixes it at creation', () => {
    renderResources();

    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toBeDisabled();
  });

  it('lets the user pick the architecture of a profile that does not exist yet', () => {
    renderResources({ vm: colimaVm('Missing') });

    expect(
      screen.getByRole('combobox', { name: 'Architecture' })
    ).toBeEnabled();
    expect(screen.getByText(/does not exist yet/)).toBeInTheDocument();
  });

  it('caps CPU cores at the cores of the Mac', () => {
    renderResources();

    expect(screen.getByLabelText('CPU cores')).toHaveAttribute('max', '12');
  });

  it('does not offer to shrink the disk of an existing profile', () => {
    renderResources();

    expect(screen.getByLabelText('Disk (GB)')).toHaveAttribute('min', '60');
  });

  it('lets the resources of a running VM change and says they apply on a restart', async () => {
    const user = userEvent.setup();
    const { onChangeSetting } = renderResources({
      vm: colimaVm('Running'),
      isEngineRunning: true,
    });

    expect(screen.getByLabelText('CPU cores')).toBeEnabled();
    expect(
      screen.getByText(/Changes apply when the engine restarts/)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('switch', {
        name: 'Propagate file changes (hot reload)',
      })
    );

    expect(onChangeSetting).toHaveBeenCalledWith('mount_inotify', true);
  });

  it('offers no restart while a running VM has no pending change', () => {
    renderResources({ vm: colimaVm('Running'), isEngineRunning: true });

    expect(
      screen.queryByRole('button', { name: 'Restart Engine' })
    ).not.toBeInTheDocument();
  });

  it('restarts a running VM to apply a pending change', async () => {
    const user = userEvent.setup();
    const { onRestartEngine } = renderResources({
      vm: colimaVm('Running'),
      changes: { cpus: 4 },
      isEngineRunning: true,
    });

    expect(
      screen.getByText('Restart the engine to apply these changes')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Restarting stops every running container/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restart Engine' }));

    expect(onRestartEngine).toHaveBeenCalledTimes(1);
  });

  it('applies the pending change of a stopped VM on start, not with a restart', () => {
    renderResources({ changes: { cpus: 4 } });

    expect(
      screen.queryByRole('button', { name: 'Restart Engine' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Changes apply when the engine starts/)
    ).toBeInTheDocument();
  });

  it('locks the form while an engine operation runs', () => {
    renderResources({
      vm: colimaVm('Running'),
      changes: { cpus: 4 },
      isEngineRunning: true,
      isBusy: true,
    });

    expect(screen.getByLabelText('CPU cores')).toBeDisabled();
    expect(
      screen.getByRole('switch', {
        name: 'Propagate file changes (hot reload)',
      })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Restart Engine' })
    ).toBeDisabled();
  });

  it('warns about a slow VM the backend reports', () => {
    renderResources({
      vm: colimaVm('Running', [
        { kind: 'FewCpus', cpus: 2 },
        { kind: 'RosettaOff' },
      ]),
      isEngineRunning: true,
    });

    expect(
      screen.getByText('The engine runs on only 2 CPU cores')
    ).toBeInTheDocument();
    expect(screen.getByText(/than with all 12 cores/)).toBeInTheDocument();
    expect(screen.getByText('Rosetta is off')).toBeInTheDocument();
  });

  it('names a single CPU core in the singular', () => {
    renderResources({
      vm: colimaVm('Running', [{ kind: 'FewCpus', cpus: 1 }]),
      isEngineRunning: true,
    });

    expect(
      screen.getByText('The engine runs on only 1 CPU core')
    ).toBeInTheDocument();
  });
});
