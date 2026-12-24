import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { ConfigService } from '../../../../lib/config';
import { EngineChoice } from '../../../../types/config';
import { EngineOptions } from '../../../../types/engine-options';
import { errorMessage } from '../../../../utils/error-message';

type EngineOptionsOperation = 'switch' | 'stop';

interface EngineOptionsFailure {
  operation: EngineOptionsOperation;
  title: string;
  reason: string;
}

export type EngineOptionsControl = ReturnType<typeof useEngineOptions>;

export function useEngineOptions(connectedEndpoint: string | null | undefined) {
  const [options, setOptions] = useState<EngineOptions | null>();
  const [readError, setReadError] = useState<string | null>(null);
  const [operation, setOperation] = useState<EngineOptionsOperation | null>(
    null
  );
  const [failure, setFailure] = useState<EngineOptionsFailure | null>(null);
  const latestRead = useRef(0);

  const read = useCallback(() => {
    const request = ++latestRead.current;
    const isLatest = () => request === latestRead.current;
    return invoke<EngineOptions | null>('get_engine_options').then(
      current => {
        if (isLatest()) {
          setOptions(current);
          setReadError(null);
        }
      },
      error => {
        console.error('Failed to check the engines:', error);
        if (isLatest()) {
          setReadError(errorMessage(error));
        }
      }
    );
  }, []);

  useEffect(() => {
    read();
  }, [read]);

  const lastEndpoint = useRef(connectedEndpoint);
  useEffect(() => {
    if (connectedEndpoint === undefined) {
      return;
    }
    const wasKnown = lastEndpoint.current !== undefined;
    const hasChanged = lastEndpoint.current !== connectedEndpoint;
    lastEndpoint.current = connectedEndpoint;
    if (wasKnown && hasChanged) {
      read();
    }
  }, [read, connectedEndpoint]);

  useEffect(() => {
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);

  const run = async (
    started: EngineOptionsOperation,
    failureTitle: string,
    work: () => Promise<void>
  ) => {
    setOperation(started);
    setFailure(null);
    try {
      await work();
    } catch (error) {
      console.error(`${failureTitle}:`, error);
      setFailure({
        operation: started,
        title: failureTitle,
        reason: errorMessage(error),
      });
    } finally {
      setOperation(null);
    }
  };

  const chooseDetectedEngine = (onChosen: () => void) =>
    run('switch', 'Could not switch the engine', async () => {
      const choice = EngineChoice.DetectedEngine;
      await ConfigService.getInstance().updateEngineChoice(choice);
      setOptions(known => known && { ...known, choice });
      onChosen();
      read();
    });

  const showNookatEngineInUse = () => {
    setOptions(
      known =>
        known && {
          ...known,
          choice: EngineChoice.NookatEngine,
          nookat_engine: { state: 'Running' },
        }
    );
    read();
  };

  return {
    options,
    readError,
    operation,
    failure,
    showNookatEngineInUse,
    readAgain: read,
    retry: () => {
      setReadError(null);
      return read();
    },
    dismissFailure: () => setFailure(null),
    switchToDetectedEngine: (name: string, onSwitched: () => void) =>
      chooseDetectedEngine(() => {
        toast.success(`Switched to ${name}`);
        onSwitched();
      }),
    stayOnDetectedEngine: chooseDetectedEngine,
    stopUnusedEngine: (engine: EngineChoice, name: string) =>
      run('stop', `Could not stop ${name}`, async () => {
        await invoke('stop_unused_engine', { engine });
        toast.success(`${name} stopped`);
        await read();
      }),
  };
}
