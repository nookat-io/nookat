import { useCallback, useRef } from 'react';

export function useReturnFocus<T extends HTMLElement>() {
  const target = useRef<T | null>(null);

  const setTarget = useCallback((element: T | null) => {
    target.current = element;
  }, []);

  const returnFocus = useCallback((event: Event) => {
    if (target.current?.isConnected) {
      event.preventDefault();
      target.current.focus();
    }
  }, []);

  return [setTarget, returnFocus] as const;
}
