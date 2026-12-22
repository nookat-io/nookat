import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EngineActions, EngineProgress } from './engine-actions';
import { ColimaEngineStopProgressType } from '../types';

const progressAt = (step: string): ColimaEngineStopProgressType => ({
  step,
  message: '',
  percentage: 100,
  logs: [],
});

function renderActions(
  isEngineRunning: boolean,
  { isStopping = false, isRestarting = false } = {}
) {
  const onStartEngine = vi.fn();
  const onStopEngine = vi.fn();
  const onRestartEngine = vi.fn();
  render(
    <EngineActions
      isEngineRunning={isEngineRunning}
      isBusy={isStopping || isRestarting}
      isStopping={isStopping}
      isRestarting={isRestarting}
      onStartEngine={onStartEngine}
      onStopEngine={onStopEngine}
      onRestartEngine={onRestartEngine}
    />
  );
  return { onStartEngine, onStopEngine, onRestartEngine };
}

describe('EngineActions', () => {
  it('starts a stopped engine', async () => {
    const user = userEvent.setup();
    const { onStartEngine } = renderActions(false);

    await user.click(screen.getByRole('button', { name: 'Start Engine' }));

    expect(onStartEngine).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', { name: 'Stop Engine' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Restart Engine' })
    ).not.toBeInTheDocument();
  });

  it('stops a running engine without asking, since it starts again', async () => {
    const user = userEvent.setup();
    const { onStopEngine } = renderActions(true);

    await user.click(screen.getByRole('button', { name: 'Stop Engine' }));

    expect(onStopEngine).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows that the engine is stopping and cannot be stopped twice', () => {
    renderActions(true, { isStopping: true });

    expect(screen.getByRole('button', { name: 'Stopping...' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Restart Engine' })
    ).toBeDisabled();
  });

  it('restarts a running engine without asking, since a restart loses no data', async () => {
    const user = userEvent.setup();
    const { onRestartEngine, onStopEngine } = renderActions(true);

    await user.click(screen.getByRole('button', { name: 'Restart Engine' }));

    expect(onRestartEngine).toHaveBeenCalledTimes(1);
    expect(onStopEngine).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows that the engine is restarting and offers neither restart nor stop', () => {
    renderActions(true, { isRestarting: true });

    expect(
      screen.getByRole('button', { name: 'Restarting...' })
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stop Engine' })).toBeDisabled();
  });
});

describe('EngineProgress', () => {
  it('shows nothing while no operation has run', () => {
    const { container } = render(
      <EngineProgress
        installationOperation="start"
        installationStep="idle"
        installationProgress={progressAt('')}
        stopStep="idle"
        stopProgress={progressAt('')}
        error={null}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('reports a failed stop once, even though the engine start earlier in the session finished', () => {
    render(
      <EngineProgress
        installationOperation="start"
        installationStep="complete"
        installationProgress={progressAt('Engine Ready!')}
        stopStep="error"
        stopProgress={progressAt('Stopping Engine...')}
        error="colima stop: exit status 1"
      />
    );

    expect(screen.getByText('Engine Ready!')).toBeInTheDocument();
    expect(screen.getAllByText('colima stop: exit status 1')).toHaveLength(1);
    expect(screen.getByText('Engine stop failed')).toBeInTheDocument();
    expect(screen.queryByText('Installation failed')).not.toBeInTheDocument();
    expect(screen.queryByText('Engine start failed')).not.toBeInTheDocument();
  });
});
