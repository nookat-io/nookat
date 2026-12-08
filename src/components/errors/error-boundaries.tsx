import { Component, ErrorInfo, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import { Crash, CrashPlace, describeCrashPlace } from '../../lib/crash-report';
import { pageNameOf } from '../layout/navigation';
import { CrashScreen } from './crash-screen';
import { logCaughtErrorWhileDeveloping } from './caught-errors';

interface CrashBoundaryProps {
  place: CrashPlace;
  resetKey?: string;
  fallback: (crash: Crash, reset: () => void) => ReactNode;
  children: ReactNode;
}

interface CrashBoundaryState {
  failed: boolean;
  crash: Crash | null;
}

const NO_CRASH: CrashBoundaryState = { failed: false, crash: null };

class CrashBoundary extends Component<CrashBoundaryProps, CrashBoundaryState> {
  state: CrashBoundaryState = NO_CRASH;

  static getDerivedStateFromError(): Partial<CrashBoundaryState> {
    return { failed: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    const { place } = this.props;
    Sentry.withScope(scope => {
      describeCrashPlace(scope, place);
      Sentry.captureReactException(error, errorInfo, {
        mechanism: {
          handled: true,
          type: 'auto.function.react.error_boundary',
        },
      });
    });
    const componentStack = errorInfo.componentStack ?? '';
    logCaughtErrorWhileDeveloping(error, componentStack);
    this.setState({ crash: { error, componentStack, place } });
  }

  componentDidUpdate(previous: CrashBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.reset();
    }
  }

  reset = () => {
    this.setState(NO_CRASH);
  };

  render() {
    const { failed, crash } = this.state;
    if (!failed) {
      return this.props.children;
    }
    return crash && this.props.fallback(crash, this.reset);
  }
}

const APP: CrashPlace = { kind: 'app' };

export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <CrashBoundary
      place={APP}
      fallback={crash => (
        <div className="h-screen bg-background pt-6" data-tauri-drag-region>
          <CrashScreen
            crash={crash}
            reloadLabel="Reload Nookat"
            onReload={() => window.location.reload()}
            className="h-full"
          />
        </div>
      )}
    >
      {children}
    </CrashBoundary>
  );
}

export function PageErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  return (
    <CrashBoundary
      place={{ kind: 'page', page: pageNameOf(pathname) ?? pathname }}
      resetKey={pathname}
      fallback={(crash, reset) => (
        <CrashScreen
          crash={crash}
          reloadLabel="Reload page"
          onReload={reset}
          className="h-full"
        />
      )}
    >
      {children}
    </CrashBoundary>
  );
}
