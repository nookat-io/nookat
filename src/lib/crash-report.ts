import * as Sentry from '@sentry/react';
import { sentryDsn, sentryOptions } from './sentry-options';

export type CrashPlace = { kind: 'app' } | { kind: 'page'; page: string };

export interface Crash {
  error: unknown;
  componentStack: string;
  place: CrashPlace;
}

const DELIVERY_TIMEOUT_MS = 10_000;

export function canSendCrashReports(): boolean {
  return sentryDsn() !== '';
}

export function describeCrashPlace(scope: Sentry.Scope, place: CrashPlace) {
  scope.setTag('crash.boundary', place.kind);
  if (place.kind === 'page') {
    scope.setTag('crash.page', place.page);
  }
}

export async function sendCrashReport(crash: Crash): Promise<boolean> {
  let delivered = false;
  const client = new Sentry.BrowserClient({
    ...sentryOptions(),
    integrations: [Sentry.linkedErrorsIntegration()],
    stackParser: Sentry.defaultStackParser,
    transport: options => {
      const transport = Sentry.makeFetchTransport(options);
      return {
        ...transport,
        send: async envelope => {
          const response = await transport.send(envelope);
          delivered = isSuccess(response.statusCode);
          return response;
        },
      };
    },
  });
  const scope = new Sentry.Scope();
  scope.setClient(client);
  client.init();

  describeCrashPlace(scope, crash.place);
  scope.setContext('react', { componentStack: crash.componentStack });
  scope.captureException(crash.error);

  await client.close(DELIVERY_TIMEOUT_MS);
  return delivered;
}

function isSuccess(statusCode: number | undefined): boolean {
  return statusCode !== undefined && statusCode >= 200 && statusCode < 300;
}
