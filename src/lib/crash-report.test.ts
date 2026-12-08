import { afterEach, describe, expect, it, vi } from 'vitest';
import packageJson from '../../package.json';

const network = vi.hoisted(() => ({
  envelopes: [] as string[],
  answer: (): Promise<{ statusCode?: number }> =>
    Promise.resolve({ statusCode: 200 }),
}));

vi.mock('@sentry/react', async importOriginal => {
  const sentry = await importOriginal<typeof import('@sentry/react')>();
  return {
    ...sentry,
    makeFetchTransport: (
      options: Parameters<typeof sentry.makeFetchTransport>[0]
    ) =>
      sentry.createTransport(options, request => {
        network.envelopes.push(String(request.body));
        return network.answer();
      }),
  };
});

const DSN = 'https://public@o1.ingest.sentry.io/42';

async function crashReportModule(dsn = DSN) {
  vi.stubEnv('VITE_SENTRY_DSN', dsn);
  vi.resetModules();
  return import('./crash-report');
}

function sentEvent() {
  expect(network.envelopes).toHaveLength(1);
  const [, , payload] = network.envelopes[0].split('\n');
  return JSON.parse(payload);
}

const crash = {
  error: new TypeError("Cannot read properties of undefined (reading 'map')"),
  componentStack: '\n    at ImagesTable\n    at ImagesPage',
  place: { kind: 'page', page: 'Images' } as const,
};

describe('sendCrashReport', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    network.envelopes = [];
    network.answer = () => Promise.resolve({ statusCode: 200 });
  });

  it('sends the error, where it happened and the app version once', async () => {
    const { sendCrashReport } = await crashReportModule();

    expect(await sendCrashReport(crash)).toBe(true);

    const event = sentEvent();
    expect(event.exception.values.at(-1)).toMatchObject({
      type: 'TypeError',
      value: "Cannot read properties of undefined (reading 'map')",
    });
    expect(event.tags).toEqual({
      'crash.boundary': 'page',
      'crash.page': 'Images',
    });
    expect(event.contexts.react).toEqual({
      componentStack: crash.componentStack,
    });
    expect(event.release).toBe(packageJson.version);
    expect(event.user).toBeUndefined();
  });

  it('says the report was not sent when Sentry refuses it', async () => {
    const { sendCrashReport } = await crashReportModule();
    network.answer = () => Promise.resolve({ statusCode: 429 });

    expect(await sendCrashReport(crash)).toBe(false);
  });

  it('says the report was not sent when the network fails', async () => {
    const { sendCrashReport } = await crashReportModule();
    network.answer = () => Promise.reject(new TypeError('Load failed'));

    expect(await sendCrashReport(crash)).toBe(false);
  });

  it('can send reports only in builds with a DSN', async () => {
    expect((await crashReportModule()).canSendCrashReports()).toBe(true);
    expect((await crashReportModule('')).canSendCrashReports()).toBe(false);
  });
});
