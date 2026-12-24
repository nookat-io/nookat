import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { recordCommands } from '../../../../tests/containers';
import { usingDetectedEngine } from '../../../../tests/engine-options';
import { later } from '../../../../tests/engine-setup';
import { EngineOptions } from '../../../../types/engine-options';
import { useEngineOptions } from './use-engine-options';

const ORBSTACK_ENDPOINT = 'unix:///Users/me/.orbstack/run/docker.sock';

function renderOptions(firstEndpoint?: string | null) {
  const reads: ReturnType<typeof later<EngineOptions>>[] = [];
  recordCommands({
    get_engine_options: () => {
      reads.push(later<EngineOptions>());
      return reads[reads.length - 1].promise;
    },
  });
  const { result, rerender } = renderHook(
    ({ endpoint }) => useEngineOptions(endpoint),
    { initialProps: { endpoint: firstEndpoint } }
  );
  return {
    options: () => result.current.options,
    connectTo: (endpoint: string | null | undefined) =>
      act(async () => rerender({ endpoint })),
    reads,
    answer: (read: number, options: EngineOptions) =>
      act(async () => reads[read].answer(options)),
  };
}

const focusTheWindow = () =>
  act(async () => {
    window.dispatchEvent(new Event('focus'));
  });

const BEFORE = usingDetectedEngine('Running');
const AFTER = usingDetectedEngine('Stopped');

describe('useEngineOptions', () => {
  it('reads the options again when the window gets the focus, with the old answer meanwhile', async () => {
    const { options, reads, answer } = renderOptions(ORBSTACK_ENDPOINT);
    expect(options()).toBeUndefined();
    await answer(0, BEFORE);

    await focusTheWindow();

    expect(reads).toHaveLength(2);
    expect(options()).toEqual(BEFORE);
    await answer(1, AFTER);
    expect(options()).toEqual(AFTER);
  });

  it('ignores an answer that is older than the newest request', async () => {
    const { options, answer } = renderOptions(ORBSTACK_ENDPOINT);
    await focusTheWindow();

    await answer(1, AFTER);
    await answer(0, BEFORE);

    expect(options()).toEqual(AFTER);
  });

  it('reads the options again when the connected engine changes, but not when it becomes known', async () => {
    const { connectTo, reads } = renderOptions();
    await connectTo(ORBSTACK_ENDPOINT);
    expect(reads).toHaveLength(1);

    await connectTo(null);
    expect(reads).toHaveLength(2);

    await connectTo(undefined);
    await connectTo(ORBSTACK_ENDPOINT);
    expect(reads).toHaveLength(3);
  });
});
