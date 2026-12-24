import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { recordCommands } from '../../tests/containers';
import { announceSetup, engineSetup, later } from '../../tests/engine-setup';
import { EngineSetup } from '../../types/engine-setup';
import { useEngineSetup } from './use-engine-setup';

function renderSetup({
  current = () => null,
  start = () => engineSetup(),
}: {
  current?: () => unknown;
  start?: () => unknown;
} = {}) {
  const sent = recordCommands(
    { get_engine_setup: current, set_up_nookat_engine: start },
    { shouldMockEvents: true }
  );
  const onComplete = vi.fn();
  const { result, unmount } = renderHook(() => useEngineSetup(onComplete));
  const count = (cmd: string) => sent.filter(sent => sent.cmd === cmd).length;
  const ready = () =>
    waitFor(() => expect(count('get_engine_setup')).toBe(1)).then(() =>
      act(async () => {})
    );
  return { control: () => result.current, onComplete, count, ready, unmount };
}

describe('useEngineSetup', () => {
  it('shows a setup that already runs without a click', async () => {
    const running = engineSetup({ step: 'DownloadImage' });
    const { control, ready, count } = renderSetup({ current: () => running });

    await ready();

    expect(control()).toMatchObject({ setup: running, isBusy: true });
    expect(count('set_up_nookat_engine')).toBe(0);
  });

  it('keeps an event that arrives before the answer about the current setup', async () => {
    const answer = later<EngineSetup | null>();
    const { control, ready } = renderSetup({ current: () => answer.promise });
    await ready();

    await announceSetup({ step: 'StartVm' });
    await act(async () => answer.answer(engineSetup()));

    expect(control().setup?.step).toBe('StartVm');
  });

  it('keeps an event that arrives before the answer of the setup command', async () => {
    const answer = later<EngineSetup>();
    const { control, ready } = renderSetup({ start: () => answer.promise });
    await ready();

    act(() => {
      control().start();
    });
    await announceSetup({ step: 'InstallPrograms' });
    await act(async () => answer.answer(engineSetup()));

    expect(control()).toMatchObject({
      setup: { step: 'InstallPrograms' },
      isBusy: true,
    });
  });

  it('is busy from the click on and shows the first state the command returns', async () => {
    const answer = later<EngineSetup>();
    const { control, ready, count } = renderSetup({
      start: () => answer.promise,
    });
    await ready();
    expect(control().isBusy).toBe(false);

    act(() => {
      control().start();
    });
    expect(control()).toMatchObject({ setup: null, isBusy: true });
    await act(async () => answer.answer(engineSetup()));

    expect(control()).toMatchObject({ setup: engineSetup(), isBusy: true });
    expect(count('set_up_nookat_engine')).toBe(1);
  });

  it('hides the old failure while the setup is requested again', async () => {
    const answer = later<EngineSetup>();
    const failed = engineSetup({
      status: 'Failed',
      step: 'DownloadImage',
      error: 'no network',
    });
    const { control, ready } = renderSetup({
      current: () => failed,
      start: () => answer.promise,
    });
    await ready();
    expect(control()).toMatchObject({ setup: failed, isBusy: false });

    act(() => {
      control().start();
    });

    expect(control()).toMatchObject({
      setup: { status: 'Running', step: 'DownloadImage', error: null },
      isBusy: true,
    });
  });

  it('gives the reason when the command fails and can start again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { control, ready } = renderSetup({
      start: () => Promise.reject('Could not determine home directory'),
    });
    await ready();

    await act(() => control().start());

    expect(control()).toMatchObject({
      setup: null,
      isBusy: false,
      commandError: 'Could not determine home directory',
    });
  });

  it('reports a completed setup once and stays busy until the page opens', async () => {
    const { control, ready, onComplete } = renderSetup();
    await ready();

    await announceSetup({ step: 'StartVm' });
    expect(onComplete).not.toHaveBeenCalled();
    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(control().isBusy).toBe(true);
  });

  it('stops listening when the screen closes', async () => {
    const { ready, onComplete, unmount } = renderSetup();
    await ready();

    unmount();
    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(onComplete).not.toHaveBeenCalled();
  });
});
