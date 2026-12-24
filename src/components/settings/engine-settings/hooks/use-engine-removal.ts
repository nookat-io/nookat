import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { EngineRemoval } from '../../../../types/engine-removal';
import { EngineSetup } from '../../../../types/engine-setup';
import { errorMessage } from '../../../../utils/error-message';
import { NOOKAT_ENGINE_NAME } from '../engine-options';

export type EngineRemovalOperation = 'reset' | 'remove';

interface EngineRemovalFailure {
  title: string;
  reason: string;
}

interface EngineRemovalCallbacks {
  onSetupStarted: (setup: EngineSetup) => void;
  onRemoved: () => void;
}

export type EngineRemovalControl = ReturnType<typeof useEngineRemoval>;

export function useEngineRemoval({
  onSetupStarted,
  onRemoved,
}: EngineRemovalCallbacks) {
  const [operation, setOperation] = useState<EngineRemovalOperation | null>(
    null
  );
  const [failure, setFailure] = useState<EngineRemovalFailure | null>(null);

  const run = async (
    started: EngineRemovalOperation,
    work: () => Promise<void>
  ) => {
    setOperation(started);
    setFailure(null);
    try {
      await work();
    } catch (error) {
      const title = `Could not ${started} ${NOOKAT_ENGINE_NAME}`;
      console.error(`${title}:`, error);
      setFailure({ title, reason: errorMessage(error) });
    } finally {
      setOperation(null);
    }
  };

  return {
    operation,
    failure,
    reset: () =>
      run('reset', async () => {
        onSetupStarted(await invoke<EngineSetup>('reset_nookat_engine'));
      }),
    remove: () =>
      run('remove', async () => {
        const removal = await invoke<EngineRemoval>('remove_nookat_engine');
        toast.success(`${NOOKAT_ENGINE_NAME} removed`, {
          description: removal.programs_kept_for_colima
            ? 'Its programs stay in ~/.nookat/engine, because your Colima needs them.'
            : undefined,
        });
        onRemoved();
      }),
  };
}
