import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { EngineSetup } from '../../types/engine-setup';
import { errorMessage } from '../../utils/error-message';

const ENGINE_SETUP_UPDATE = 'engine-setup-update';

export interface EngineSetupControl {
  setup: EngineSetup | null;
  isBusy: boolean;
  commandError: string | null;
  start: () => Promise<void>;
}

function whileRequestedAgain(setup: EngineSetup): EngineSetup {
  return setup.status === 'Failed'
    ? { ...setup, status: 'Running', error: null }
    : setup;
}

export function useEngineSetup(onComplete: () => void): EngineSetupControl {
  const [setup, setSetup] = useState<EngineSetup | null>(null);
  const [isRequested, setIsRequested] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const appliedUpdateCount = useRef(0);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const applyUpdate = useCallback((update: EngineSetup) => {
    appliedUpdateCount.current += 1;
    setSetup(update);
    setCommandError(null);
    if (update.status === 'Complete') {
      onCompleteRef.current();
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    const listenThenReadCurrentSetup = async () => {
      const stopListening = await listen<EngineSetup>(
        ENGINE_SETUP_UPDATE,
        event => {
          if (!cancelled) applyUpdate(event.payload);
        }
      );
      if (cancelled) {
        stopListening();
        return;
      }
      unlisten = stopListening;

      const updatesBeforeRead = appliedUpdateCount.current;
      const current = await invoke<EngineSetup | null>('get_engine_setup');
      const isNewest = appliedUpdateCount.current === updatesBeforeRead;
      if (!cancelled && isNewest) {
        setSetup(current);
      }
    };

    listenThenReadCurrentSetup().catch(err =>
      console.warn('Could not read the state of the engine setup:', err)
    );

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [applyUpdate]);

  const start = useCallback(async () => {
    setIsRequested(true);
    setCommandError(null);
    const updatesBeforeRequest = appliedUpdateCount.current;
    try {
      const firstState = await invoke<EngineSetup>('set_up_nookat_engine');
      if (appliedUpdateCount.current === updatesBeforeRequest) {
        applyUpdate(firstState);
      }
    } catch (err) {
      console.error('The engine setup could not start:', err);
      setCommandError(errorMessage(err));
    } finally {
      setIsRequested(false);
    }
  }, [applyUpdate]);

  const isRunningOrComplete = setup !== null && setup.status !== 'Failed';

  return {
    setup: setup && isRequested ? whileRequestedAgain(setup) : setup,
    isBusy: isRequested || isRunningOrComplete,
    commandError,
    start,
  };
}
