import { Crash, CrashPlace } from '../../lib/crash-report';

export function crashHeadline(error: unknown): string {
  if (error instanceof Error) {
    return error.message ? `${error.name}: ${error.message}` : error.name;
  }
  return String(error);
}

export function crashStack(crash: Crash): string {
  const headline = crashHeadline(crash.error);
  const stack =
    crash.error instanceof Error && crash.error.stack
      ? withoutHeadline(crash.error.stack.trim(), headline)
      : '';
  const componentStack = crash.componentStack.trim();

  return [
    headline,
    stack,
    componentStack && `Component stack:\n${componentStack}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function crashReportText(crash: Crash, appVersion: string): string {
  return [
    `Nookat ${appVersion}, ${placeName(crash.place)}`,
    crashStack(crash),
  ].join('\n\n');
}

function placeName(place: CrashPlace): string {
  return place.kind === 'page' ? `${place.page} page` : 'app window';
}

function withoutHeadline(stack: string, headline: string): string {
  return stack.startsWith(headline)
    ? stack.slice(headline.length).trim()
    : stack;
}
