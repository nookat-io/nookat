import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';
import { errorMessage } from '../../../utils/error-message';
import { TerminalSetup } from './types';

export type TerminalOperation = 'connect' | 'disconnect';

interface TerminalFailure {
  title: string;
  reason: string;
}

const COMMANDS: Record<TerminalOperation, string> = {
  connect: 'connect_terminal',
  disconnect: 'disconnect_terminal',
};

const FAILURE_TITLES: Record<TerminalOperation, string> = {
  connect: 'Could not connect the terminal completely',
  disconnect: 'Could not disconnect the terminal completely',
};

function toastSuccess(
  operation: TerminalOperation,
  setup: TerminalSetup | null
) {
  if (operation === 'connect') {
    if (setup?.docker?.engine === 'nookat_engine') {
      toast.success('Terminal connected', {
        description: 'Open a new terminal window to use docker.',
      });
    }
    return;
  }
  toast.success('Terminal disconnected', {
    description:
      setup?.docker &&
      `docker commands use the context "${setup.docker.context}".`,
  });
}

export function useTerminalSetup(engineEndpoint: string | null) {
  const [setup, setSetup] = useState<TerminalSetup | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [operation, setOperation] = useState<TerminalOperation | null>(null);
  const [failure, setFailure] = useState<TerminalFailure | null>(null);
  const latestRead = useRef(0);

  const read = useCallback(() => {
    const request = ++latestRead.current;
    const isLatest = () => request === latestRead.current;
    return invoke<TerminalSetup | null>('get_terminal_setup').then(
      current => {
        if (isLatest()) {
          setSetup(current);
          setReadError(null);
        }
        return current;
      },
      error => {
        console.error('Failed to read the terminal setup:', error);
        if (isLatest()) {
          setReadError(errorMessage(error));
        }
        return null;
      }
    );
  }, []);

  useEffect(() => {
    read();
  }, [read, engineEndpoint]);

  const run = async (started: TerminalOperation) => {
    setOperation(started);
    setFailure(null);
    try {
      await invoke(COMMANDS[started]);
      toastSuccess(started, await read());
    } catch (error) {
      console.error(`Failed to ${started} the terminal:`, error);
      setFailure({
        title: FAILURE_TITLES[started],
        reason: errorMessage(error),
      });
      await read();
    } finally {
      setOperation(null);
    }
  };

  return {
    setup,
    readError,
    operation,
    failure,
    read,
    connect: () => run('connect'),
    disconnect: () => run('disconnect'),
  };
}
