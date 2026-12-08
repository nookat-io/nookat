import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  Loader2,
  RotateCw,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  canSendCrashReports,
  Crash,
  sendCrashReport,
} from '../../lib/crash-report';
import { readSentryStatus } from '../../lib/sentry-status';
import { crashHeadline, crashReportText, crashStack } from './crash-details';

type ReportState =
  | 'sent-automatically'
  | 'not-sendable'
  | 'unsent'
  | 'sending'
  | 'sent'
  | 'failed';

type CopyState = 'idle' | 'copied' | 'failed';

const COPIED_FOR_MS = 2000;

interface CrashScreenProps {
  crash: Crash;
  reloadLabel: string;
  onReload: () => void;
  className?: string;
}

export function CrashScreen({
  crash,
  reloadLabel,
  onReload,
  className,
}: CrashScreenProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [report, sendReport] = useCrashReport(crash);
  const [copy, copyDetails] = useCopiedDetails(crash);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <div className={cn('overflow-auto', className)}>
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-6 px-6 py-8">
        <section
          aria-labelledby="crash-screen-title"
          className="flex flex-col items-center gap-3 text-center"
        >
          <div className="rounded-full bg-destructive/10 p-3 text-destructive">
            <TriangleAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1
            id="crash-screen-title"
            ref={titleRef}
            tabIndex={-1}
            className="text-3xl font-bold text-foreground outline-none"
          >
            {crashTitle(crash)}
          </h1>
          <p className="max-w-lg text-sm text-balance text-muted-foreground">
            {crashExplanation(crash)}
          </p>
          <code className="max-w-full rounded-md bg-muted px-2 py-1 font-mono text-xs text-foreground break-words">
            {crashHeadline(crash.error)}
          </code>
        </section>

        <div className="flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={onReload}>
              <RotateCw className="h-4 w-4 mr-2" aria-hidden="true" />
              {reloadLabel}
            </Button>
            {(report === 'unsent' ||
              report === 'sending' ||
              report === 'failed') && (
              <Button
                variant="outline"
                onClick={sendReport}
                disabled={report === 'sending'}
              >
                {report === 'sending' ? (
                  <Loader2
                    className="h-4 w-4 mr-2 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                )}
                {report === 'sending' ? 'Sending...' : 'Send crash report'}
              </Button>
            )}
            <Button variant="outline" onClick={copyDetails}>
              {copy === 'copied' ? (
                <Check className="h-4 w-4 mr-2" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
              )}
              {COPY_LABELS[copy]}
            </Button>
          </div>
          <p
            aria-live="polite"
            className={cn(
              'min-h-5 max-w-lg text-center text-sm',
              report === 'failed' ? 'text-destructive' : 'text-muted-foreground'
            )}
          >
            {REPORT_MESSAGES[report]}
          </p>
        </div>

        <details className="group w-full rounded-md border text-left">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
            Technical details
          </summary>
          <pre className="max-h-64 overflow-auto border-t px-4 py-3 font-mono text-xs text-muted-foreground whitespace-pre">
            {crashStack(crash)}
          </pre>
        </details>
      </div>
    </div>
  );
}

const COPY_LABELS: Record<CopyState, string> = {
  idle: 'Copy details',
  copied: 'Copied',
  failed: 'Copy failed',
};

const REPORT_MESSAGES: Record<ReportState, string> = {
  'sent-automatically':
    'Nookat sent a crash report, because crash reporting is on.',
  'not-sendable': '',
  unsent: 'Crash reporting is off, so nothing was sent.',
  sending: 'Crash reporting is off, so nothing was sent.',
  sent: 'Crash report sent. Thank you.',
  failed:
    'The crash report could not be sent. Check your connection and try again.',
};

function crashTitle(crash: Crash): string {
  return crash.place.kind === 'page'
    ? `Nookat could not show the ${crash.place.page} page`
    : 'Nookat stopped working';
}

function crashExplanation(crash: Crash): string {
  return crash.place.kind === 'page'
    ? 'Something in Nookat failed while showing this page. Your containers keep running, and the other pages still work.'
    : 'Something in Nookat failed. Your containers keep running. Reload Nookat to continue.';
}

function initialReportState(): ReportState {
  if (readSentryStatus().isInitialized) {
    return 'sent-automatically';
  }
  return canSendCrashReports() ? 'unsent' : 'not-sendable';
}

function useCrashReport(crash: Crash): [ReportState, () => void] {
  const [report, setReport] = useState<ReportState>(initialReportState);

  const sendReport = () => {
    setReport('sending');
    sendCrashReport(crash).then(
      delivered => setReport(delivered ? 'sent' : 'failed'),
      () => setReport('failed')
    );
  };

  return [report, sendReport];
}

function useCopiedDetails(crash: Crash): [CopyState, () => void] {
  const [copy, setCopy] = useState<CopyState>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const showForAMoment = (state: CopyState) => {
    clearTimeout(resetTimer.current);
    setCopy(state);
    resetTimer.current = setTimeout(() => setCopy('idle'), COPIED_FOR_MS);
  };

  const copyDetails = () => {
    navigator.clipboard
      .writeText(crashReportText(crash, import.meta.env.VITE_APP_VERSION))
      .then(
        () => showForAMoment('copied'),
        () => showForAMoment('failed')
      );
  };

  return [copy, copyDetails];
}
