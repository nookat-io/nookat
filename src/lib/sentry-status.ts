import { useSyncExternalStore } from 'react';

export interface SentryStatus {
  isInitialized: boolean;
  error: string | null;
}

export const SENTRY_OFF: SentryStatus = { isInitialized: false, error: null };
export const SENTRY_ON: SentryStatus = { isInitialized: true, error: null };

let sentryStatus = SENTRY_OFF;
const sentryStatusListeners = new Set<() => void>();

export function publishSentryStatus(status: SentryStatus) {
  sentryStatus = status;
  sentryStatusListeners.forEach(listener => listener());
}

export function readSentryStatus() {
  return sentryStatus;
}

function subscribeToSentryStatus(listener: () => void) {
  sentryStatusListeners.add(listener);
  return () => {
    sentryStatusListeners.delete(listener);
  };
}

export function useSentryStatus() {
  return useSyncExternalStore(subscribeToSentryStatus, readSentryStatus);
}
