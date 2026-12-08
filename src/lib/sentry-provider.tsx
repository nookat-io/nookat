import * as Sentry from '@sentry/react';
import React, { useEffect } from 'react';
import { useConfig } from '../hooks/use-config';
import { SentryContext } from '../contexts/sentry-context';
import { errorMessage } from '../utils/error-message';
import { sentryDsn, sentryOptions } from './sentry-options';
import {
  publishSentryStatus,
  readSentryStatus,
  SENTRY_OFF,
  SENTRY_ON,
  SentryStatus,
  useSentryStatus,
} from './sentry-status';

const createIntegrations = () => [
  Sentry.replayIntegration({
    maskAllText: true,
    blockAllMedia: true,
  }),
  Sentry.captureConsoleIntegration({ levels: ['error', 'warn'] }),
];

let integrationsCreatedOncePerPage: ReturnType<
  typeof createIntegrations
> | null = null;

function integrationsForInit() {
  integrationsCreatedOncePerPage ??= createIntegrations();
  return integrationsCreatedOncePerPage;
}

function initSentry(): SentryStatus {
  try {
    Sentry.init({
      ...sentryOptions(),
      integrations: integrationsForInit(),
      replaysSessionSampleRate: 0.0,
      replaysOnErrorSampleRate: 1.0,
    });
    console.log('Sentry initialized');
    return SENTRY_ON;
  } catch (err) {
    console.error('Failed to initialize Sentry:', err);
    return {
      isInitialized: false,
      error: errorMessage(err, 'Failed to initialize Sentry'),
    };
  }
}

function applyErrorReportingSetting(errorReportingEnabled: boolean) {
  if (errorReportingEnabled && sentryDsn()) {
    if (!readSentryStatus().isInitialized) {
      publishSentryStatus(initSentry());
    }
    return;
  }
  if (readSentryStatus().isInitialized) {
    Sentry.close().catch(err => console.error('Failed to close Sentry:', err));
  }
  console.log('Sentry is disabled or no DSN provided');
  publishSentryStatus(SENTRY_OFF);
}

export function SentryProvider({ children }: { children: React.ReactNode }) {
  const { config, loading } = useConfig();
  const errorReportingEnabled = config?.telemetry?.error_reporting ?? false;
  const status = useSentryStatus();

  useEffect(() => {
    if (!loading) {
      applyErrorReportingSetting(errorReportingEnabled);
    }
  }, [errorReportingEnabled, loading]);

  return (
    <SentryContext.Provider value={status}>{children}</SentryContext.Provider>
  );
}
