import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InstallationProgress } from './installation-progress';
import {
  ColimaEngineStopProgressType,
  EngineOperation,
  InstallationProgress as Progress,
} from '../types';

const progressAt = (step: string): ColimaEngineStopProgressType => ({
  step,
  message: '',
  percentage: 100,
  logs: [],
});

const running = (overrides: Partial<Progress>): Progress => ({
  step: 'Starting VM...',
  message: 'colima start default',
  percentage: null,
  logs: [],
  ...overrides,
});

describe('InstallationProgress while it runs', () => {
  it('shows an indeterminate bar and no percentage while the backend cannot tell how far it is', () => {
    render(
      <InstallationProgress
        operation="start"
        step="starting-vm"
        progress={running({ percentage: null })}
        error={null}
      />
    );

    expect(screen.getByRole('progressbar')).not.toHaveAttribute(
      'aria-valuenow'
    );
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });

  it('shows the percentage when the backend knows it', () => {
    render(
      <InstallationProgress
        operation="start"
        step="starting-vm"
        progress={running({ percentage: 42 })}
        error={null}
      />
    );

    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '42'
    );
  });

  it('shows the newest output line under the bar', () => {
    render(
      <InstallationProgress
        operation="start"
        step="starting-vm"
        progress={running({
          message: 'time="..." level=info msg="starting colima"',
        })}
        error={null}
      />
    );

    expect(
      screen.getByText('time="..." level=info msg="starting colima"')
    ).toBeInTheDocument();
  });

  it('keeps the newest log line in view', () => {
    const { rerender } = render(
      <InstallationProgress
        operation="start"
        step="starting-vm"
        progress={running({ logs: ['starting colima', 'creating the VM'] })}
        error={null}
      />
    );
    const log = screen.getByRole('log');
    Object.defineProperty(log, 'scrollHeight', {
      configurable: true,
      value: 480,
    });

    rerender(
      <InstallationProgress
        operation="start"
        step="starting-vm"
        progress={running({
          logs: ['starting colima', 'creating the VM', 'starting docker'],
        })}
        error={null}
      />
    );

    expect(log.scrollTop).toBe(480);
  });
});

describe('InstallationProgress', () => {
  it.each<[EngineOperation, string]>([
    ['start', 'Engine start failed'],
    ['stop', 'Engine stop failed'],
  ])(
    'titles a failed %s after that operation, so a failed stop is not reported as a failed start',
    (operation, title) => {
      render(
        <InstallationProgress
          operation={operation}
          step="error"
          progress={progressAt('Stopping Engine...')}
          error="colima stop: exit status 1"
        />
      );

      expect(screen.getByText(title)).toBeInTheDocument();
      expect(
        screen.getByText('colima stop: exit status 1')
      ).toBeInTheDocument();
    }
  );
});
