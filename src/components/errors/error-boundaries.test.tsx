import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  publishSentryStatus,
  SENTRY_OFF,
  SENTRY_ON,
} from '../../lib/sentry-status';
import { AppErrorBoundary, PageErrorBoundary } from './error-boundaries';

const reports = vi.hoisted(() => ({
  canSend: true,
  send: vi.fn<(crash: unknown) => Promise<boolean>>(),
}));

vi.mock('../../lib/crash-report', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/crash-report')>()),
  canSendCrashReports: () => reports.canSend,
  sendCrashReport: (crash: unknown) => reports.send(crash),
}));

const capturedReactCrashes = vi.hoisted(
  () => [] as { error: unknown; tags: Record<string, unknown> }[]
);

vi.mock('@sentry/react', async importOriginal => {
  const sentry = await importOriginal<typeof import('@sentry/react')>();
  return {
    ...sentry,
    captureReactException: (
      ...args: Parameters<typeof sentry.captureReactException>
    ) => {
      capturedReactCrashes.push({
        error: args[0],
        tags: sentry.getCurrentScope().getScopeData().tags,
      });
      return sentry.captureReactException(...args);
    },
  };
});

const imagesPage = vi.hoisted(() => ({ broken: true }));

function ImagesPage() {
  if (imagesPage.broken) {
    throw new TypeError("Cannot read properties of undefined (reading 'map')");
  }
  return <p>Images list</p>;
}

function renderPages(initialPath = '/images') {
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <nav>
        <Link to="/">Containers</Link>
        <Link to="/images">Images</Link>
      </nav>
      <PageErrorBoundary>
        <Routes>
          <Route path="/" element={<p>Containers list</p>} />
          <Route path="/images" element={<ImagesPage />} />
        </Routes>
      </PageErrorBoundary>
    </MemoryRouter>
  );
}

function BrokenShell(): never {
  throw new Error('The sidebar failed');
}

const reportButton = () =>
  screen.queryByRole('button', { name: 'Send crash report' });

describe('PageErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    imagesPage.broken = true;
    reports.canSend = true;
    reports.send.mockReset();
    publishSentryStatus(SENTRY_OFF);
  });

  afterEach(() => {
    publishSentryStatus(SENTRY_OFF);
  });

  it('shows which page failed and why, and keeps the rest of the window working', () => {
    renderPages();

    const title = screen.getByRole('heading', {
      name: 'Nookat could not show the Images page',
    });
    expect(title).toHaveFocus();
    expect(
      screen.getByText(
        "TypeError: Cannot read properties of undefined (reading 'map')"
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Containers' })).toBeVisible();
  });

  it('reports the crash through Sentry with the page it happened on', () => {
    capturedReactCrashes.length = 0;
    renderPages();

    expect(capturedReactCrashes).toEqual([
      {
        error: expect.objectContaining({ name: 'TypeError' }),
        tags: { 'crash.boundary': 'page', 'crash.page': 'Images' },
      },
    ]);
  });

  it('shows the page again after Reload page once it renders', async () => {
    const user = userEvent.setup();
    renderPages();

    imagesPage.broken = false;
    await user.click(screen.getByRole('button', { name: 'Reload page' }));

    expect(screen.getByText('Images list')).toBeInTheDocument();
  });

  it('leaves the error behind when the user opens another page', async () => {
    const user = userEvent.setup();
    renderPages();

    await user.click(screen.getByRole('link', { name: 'Containers' }));

    expect(screen.getByText('Containers list')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();

    imagesPage.broken = false;
    await user.click(screen.getByRole('link', { name: 'Images' }));
    expect(screen.getByText('Images list')).toBeInTheDocument();
  });

  it('says a report was sent when crash reporting is on, and offers no button', () => {
    publishSentryStatus(SENTRY_ON);
    renderPages();

    expect(
      screen.getByText(
        'Nookat sent a crash report, because crash reporting is on.'
      )
    ).toBeInTheDocument();
    expect(reportButton()).not.toBeInTheDocument();
  });

  it('sends one crash report on request while crash reporting is off', async () => {
    const user = userEvent.setup();
    reports.send.mockResolvedValue(true);
    renderPages();

    expect(
      screen.getByText('Crash reporting is off, so nothing was sent.')
    ).toBeInTheDocument();
    await user.click(reportButton()!);

    expect(
      await screen.findByText('Crash report sent. Thank you.')
    ).toBeInTheDocument();
    expect(reportButton()).not.toBeInTheDocument();
    expect(reports.send).toHaveBeenCalledTimes(1);
    expect(reports.send).toHaveBeenCalledWith({
      error: expect.objectContaining({
        message: "Cannot read properties of undefined (reading 'map')",
      }),
      componentStack: expect.stringContaining('ImagesPage'),
      place: { kind: 'page', page: 'Images' },
    });
  });

  it('lets the user try again when the report could not be sent', async () => {
    const user = userEvent.setup();
    reports.send.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderPages();

    await user.click(reportButton()!);
    expect(
      await screen.findByText(
        'The crash report could not be sent. Check your connection and try again.'
      )
    ).toBeInTheDocument();

    await user.click(reportButton()!);
    expect(
      await screen.findByText('Crash report sent. Thank you.')
    ).toBeInTheDocument();
  });

  it('offers no report in builds that cannot send one', () => {
    reports.canSend = false;
    renderPages();

    expect(reportButton()).not.toBeInTheDocument();
    expect(screen.queryByText(/crash report/i)).not.toBeInTheDocument();
  });

  it('copies the version, the page and the stacks for an issue', async () => {
    const user = userEvent.setup();
    renderPages();

    await user.click(screen.getByRole('button', { name: 'Copy details' }));

    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(
      new RegExp(`^Nookat ${import.meta.env.VITE_APP_VERSION}, Images page\n`)
    );
    expect(copied).toContain(
      "TypeError: Cannot read properties of undefined (reading 'map')"
    );
    expect(copied).toMatch(/Component stack:\n\s*at ImagesPage/);
  });

  it('shows the copy button again a moment after copying', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPages();

    await user.click(screen.getByRole('button', { name: 'Copy details' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    vi.advanceTimersByTime(2000);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Copy details' })
      ).toBeInTheDocument()
    );
    vi.useRealTimers();
  });
});

describe('AppErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reports.canSend = true;
    reports.send.mockReset();
    publishSentryStatus(SENTRY_OFF);
  });

  it('replaces the whole window and offers to reload Nookat', async () => {
    const user = userEvent.setup();
    reports.send.mockResolvedValue(true);
    render(
      <AppErrorBoundary>
        <BrokenShell />
      </AppErrorBoundary>
    );

    expect(
      screen.getByRole('heading', { name: 'Nookat stopped working' })
    ).toHaveFocus();
    expect(screen.getByText('Error: The sidebar failed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reload Nookat' })
    ).toBeInTheDocument();

    await user.click(reportButton()!);
    expect(reports.send).toHaveBeenCalledWith(
      expect.objectContaining({ place: { kind: 'app' } })
    );
  });
});
