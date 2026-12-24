import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { EngineSetup } from '../../types/engine-setup';
import { EngineStatus } from '../../types/engine-status';
import { errorMessage } from '../../utils/error-message';

const ENGINE_SETUP_UPDATE = 'engine-setup-update';
const ENGINE_CONNECTED = 'engine-connected';

export interface EngineSetupControl {
  setup: EngineSetup | null;
  isBusy: boolean;
  commandError: string | null;
  start: () => Promise<void>;
}

export interface ForgettableEngineSetup extends EngineSetupControl {
  forget: () => void;
  show: (setup: EngineSetup) => void;
}

const readCurrentSetup = () => invoke<EngineSetup | null>('get_engine_setup');

const warnAboutUnreadSetup = (err: unknown) =>
  console.warn('Could not read the state of the engine setup:', err);

function whileRequestedAgain(setup: EngineSetup): EngineSetup {
  return setup.status === 'Failed'
    ? { ...setup, status: 'Running', error: null }
    : setup;
}

export function useEngineSetup(
  onComplete: (forget: () => void) => void,
  engineStatus?: EngineStatus
): ForgettableEngineSetup {
  const [setup, setSetup] = useState<EngineSetup | null>(null);
  const [isRequested, setIsRequested] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const changeCount = useRef(0);
  const requestIsPending = useRef(false);
  const shownSetup = useRef<EngineSetup | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    shownSetup.current = setup;
  }, [setup]);

  const forget = useCallback(() => {
    changeCount.current += 1;
    setSetup(null);
    setCommandError(null);
  }, []);

  const applyUpdate = useCallback(
    (update: EngineSetup) => {
      changeCount.current += 1;
      setSetup(update);
      setCommandError(null);
      if (update.status === 'Complete') {
        onCompleteRef.current(forget);
      }
    },
    [forget]
  );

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

      const changesBeforeRead = changeCount.current;
      const current = await readCurrentSetup();
      const isNewest = changeCount.current === changesBeforeRead;
      if (!cancelled && isNewest) {
        setSetup(current);
      }
    };

    listenThenReadCurrentSetup().catch(warnAboutUnreadSetup);

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [applyUpdate]);

  const dropFailureTheBackendForgot = useCallback(() => {
    if (requestIsPending.current) {
      return;
    }

    const changesBeforeRead = changeCount.current;
    readCurrentSetup().then(current => {
      const isNewest = changeCount.current === changesBeforeRead;
      const showsFailure = shownSetup.current?.status === 'Failed';
      if (isNewest && showsFailure && current === null) {
        forget();
      }
    }, warnAboutUnreadSetup);
  }, [forget]);

  const engineStatusKey = JSON.stringify(engineStatus);
  const checkedStatusKey = useRef(engineStatusKey);
  useEffect(() => {
    const statusChanged = checkedStatusKey.current !== engineStatusKey;
    checkedStatusKey.current = engineStatusKey;
    if (statusChanged) {
      dropFailureTheBackendForgot();
    }
  }, [engineStatusKey, dropFailureTheBackendForgot]);

  useEffect(() => {
    const listening = listen(
      ENGINE_CONNECTED,
      dropFailureTheBackendForgot
    ).catch(err => {
      console.warn('Could not listen for engine connections:', err);
      return () => {};
    });
    return () => {
      listening.then(stopListening => stopListening());
    };
  }, [dropFailureTheBackendForgot]);

  const start = useCallback(async () => {
    requestIsPending.current = true;
    setIsRequested(true);
    setCommandError(null);
    const changesBeforeRequest = ++changeCount.current;
    try {
      const firstState = await invoke<EngineSetup>('set_up_nookat_engine');
      if (changeCount.current === changesBeforeRequest) {
        applyUpdate(firstState);
      }
    } catch (err) {
      console.error('The engine setup could not start:', err);
      setCommandError(errorMessage(err));
    } finally {
      requestIsPending.current = false;
      setIsRequested(false);
    }
  }, [applyUpdate]);

  const isRunningOrComplete = setup !== null && setup.status !== 'Failed';

  return {
    setup: setup && isRequested ? whileRequestedAgain(setup) : setup,
    isBusy: isRequested || isRunningOrComplete,
    commandError,
    start,
    forget,
    show: applyUpdate,
  };
}
