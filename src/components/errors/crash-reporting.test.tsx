import * as Sentry from '@sentry/react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  publishSentryStatus,
  SENTRY_OFF,
  SENTRY_ON,
} from '../../lib/sentry-status';
import { AppErrorBoundary, PageErrorBoundary } from './error-boundaries';
import { leaveCaughtErrorsToTheirBoundary } from './caught-errors';

let envelopes: string[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

function sentEvents() {
  return envelopes.flatMap(envelope => {
    const lines = envelope.split('\n');
    const header = lines.findIndex(line => line.includes('"type":"event"'));
    return header === -1 ? [] : [JSON.parse(lines[header + 1])];
  });
}

function Broken(): never {
  throw new Error('The images list failed');
}

describe('crash reporting with crash reporting on', () => {
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    envelopes = [];
    Sentry.init({
      dsn: 'https://public@o1.ingest.sentry.io/1',
      transport: options =>
        Sentry.createTransport(options, request => {
          envelopes.push(String(request.body));
          return Promise.resolve({ statusCode: 200 });
        }),
      integrations: [
        Sentry.captureConsoleIntegration({ levels: ['error', 'warn'] }),
      ],
    });
    publishSentryStatus(SENTRY_ON);
  });

  afterEach(async () => {
    await Sentry.close();
    publishSentryStatus(SENTRY_OFF);
  });

  it('sends one report of a page crash, tagged with the page, even though the crash is also logged', async () => {
    render(
      <MemoryRouter initialEntries={['/images']}>
        <PageErrorBoundary>
          <Routes>
            <Route path="/images" element={<Broken />} />
          </Routes>
        </PageErrorBoundary>
      </MemoryRouter>,
      { onCaughtError: leaveCaughtErrorsToTheirBoundary }
    );
    await Sentry.flush(2000);

    const events = sentEvents();
    expect(events).toHaveLength(1);
    expect(events[0].tags).toMatchObject({
      'crash.boundary': 'page',
      'crash.page': 'Images',
    });
    expect(events[0].exception.values.at(-1).value).toBe(
      'The images list failed'
    );
    expect(consoleError).toHaveBeenCalled();
    expect(
      screen.getByText(
        'Nookat sent a crash report, because crash reporting is on.'
      )
    ).toBeInTheDocument();
  });

  it('sends one report of a crash outside the pages, tagged as the app', async () => {
    render(
      <AppErrorBoundary>
        <Broken />
      </AppErrorBoundary>,
      { onCaughtError: leaveCaughtErrorsToTheirBoundary }
    );
    await Sentry.flush(2000);

    const events = sentEvents();
    expect(events).toHaveLength(1);
    expect(events[0].tags).toMatchObject({ 'crash.boundary': 'app' });
  });
});
