import { ReactNode, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CirclePause,
  Loader2,
  LucideIcon,
  Package,
  Play,
  RefreshCw,
  Settings2,
  TriangleAlert,
  Unplug,
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { EngineTimeline } from '../../types/engine-status';
import { useEngineSettingsState } from '../settings/engine-settings/hooks';
import { InstallationProgress } from '../settings/engine-settings/components';
import { InstallationStep } from '../settings/engine-settings/types';
import {
  describeTimeline,
  EngineDiagnosis,
  EngineScreenKind,
  EngineTone,
} from './engine-diagnosis';
import { NookatEngineSetup } from './nookat-engine-setup';
import { useEngineSetup } from './use-engine-setup';

export const ENGINE_SETTINGS_PATH = '/settings?tab=engine';

const TONE_STYLES: Record<EngineTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  ok: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  error: 'bg-danger-subtle text-danger',
};

const KIND_ICONS: Record<EngineScreenKind, LucideIcon> = {
  checking: Loader2,
  running: Play,
  setup: Package,
  'colima-stopped': CirclePause,
  unreachable: Unplug,
};

const BUSY_STEPS: InstallationStep[] = [
  'starting-vm',
  'restarting',
  'validating',
];

const STEPS_THAT_KEEP_THE_START_VISIBLE: InstallationStep[] = [
  ...BUSY_STEPS,
  'error',
];

function useDiagnosisFromBeforeTheStart(current: EngineDiagnosis) {
  const [beforeTheStart, setBeforeTheStart] = useState<EngineDiagnosis | null>(
    null
  );

  const onStepChange = useCallback(
    (step: InstallationStep) =>
      setBeforeTheStart(kept =>
        STEPS_THAT_KEEP_THE_START_VISIBLE.includes(step)
          ? (kept ?? current)
          : null
      ),
    [current]
  );

  return { diagnosis: beforeTheStart ?? current, onStepChange };
}

interface EngineScreenProps {
  diagnosis: EngineDiagnosis;
  timeline: EngineTimeline | null;
  isChecking: boolean;
  onRetry: () => Promise<void>;
}

export function EngineScreen({
  diagnosis: currentDiagnosis,
  timeline,
  isChecking,
  onRetry,
}: EngineScreenProps) {
  const { diagnosis, onStepChange } =
    useDiagnosisFromBeforeTheStart(currentDiagnosis);
  const timelineText = describeTimeline(diagnosis, timeline, new Date());
  const Icon =
    diagnosis.tone === 'error' ? TriangleAlert : KIND_ICONS[diagnosis.kind];

  return (
    <div className="relative h-full overflow-auto">
      <div
        className={cn(
          'mx-auto flex min-h-full w-full flex-col justify-center gap-6 px-6 py-8',
          diagnosis.kind === 'setup' ? 'max-w-3xl' : 'max-w-2xl'
        )}
      >
        <section
          aria-labelledby="engine-screen-title"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <div className={cn('rounded-full p-3', TONE_STYLES[diagnosis.tone])}>
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1
            id="engine-screen-title"
            className="text-3xl font-bold text-foreground"
          >
            {diagnosis.title}
          </h1>
          {diagnosis.detail && (
            <p className="max-w-lg text-sm text-muted-foreground break-words">
              {diagnosis.detail}
            </p>
          )}
          {diagnosis.endpoint && (
            <code className="max-w-full rounded-md bg-muted px-2 py-1 font-mono text-xs text-foreground break-all">
              {diagnosis.endpoint}
            </code>
          )}
          {diagnosis.nextStep && diagnosis.kind !== 'setup' && (
            <p className="max-w-lg text-sm font-medium text-foreground">
              {diagnosis.nextStep}
            </p>
          )}
          {timelineText && (
            <p className="text-xs text-muted-foreground">{timelineText}</p>
          )}
        </section>

        {diagnosis.kind === 'setup' && (
          <EngineSetupPanel isChecking={isChecking} onRetry={onRetry} />
        )}
        {diagnosis.engineToStart && (
          <ColimaStart
            engineName={diagnosis.engineToStart}
            onStarted={onRetry}
            onStepChange={onStepChange}
          />
        )}
        {diagnosis.kind === 'unreachable' && (
          <Actions>
            <RetryButton isChecking={isChecking} onRetry={onRetry} />
            <EngineSettingsLink />
          </Actions>
        )}
      </div>
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {children}
    </div>
  );
}

function RetryButton({
  isChecking,
  onRetry,
  variant = 'default',
}: {
  isChecking: boolean;
  onRetry: () => Promise<void>;
  variant?: 'default' | 'outline';
}) {
  return (
    <Button variant={variant} onClick={() => onRetry()} disabled={isChecking}>
      {isChecking ? (
        <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
      ) : (
        <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
      )}
      {isChecking ? 'Checking...' : 'Retry'}
    </Button>
  );
}

function EngineSettingsLink() {
  return (
    <Button variant="outline" asChild>
      <Link to={ENGINE_SETTINGS_PATH}>
        <Settings2 className="h-4 w-4 mr-2" aria-hidden="true" />
        Engine settings
      </Link>
    </Button>
  );
}

function useCheckAgainWhenDone(
  step: InstallationStep,
  checkAgain: () => Promise<void>
) {
  useEffect(() => {
    if (step === 'complete') {
      checkAgain();
    }
  }, [step, checkAgain]);
}

function EngineSetupPanel({
  isChecking,
  onRetry,
}: {
  isChecking: boolean;
  onRetry: () => Promise<void>;
}) {
  const engineSetup = useEngineSetup(onRetry);

  return (
    <div className="space-y-6">
      <NookatEngineSetup {...engineSetup} />
      {!engineSetup.isBusy && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center text-sm text-muted-foreground">
          <span>
            Already use Docker Desktop or OrbStack? Start it, and Nookat
            connects to it by itself.
          </span>
          <RetryButton
            isChecking={isChecking}
            onRetry={onRetry}
            variant="outline"
          />
        </div>
      )}
    </div>
  );
}

function ColimaStart({
  engineName,
  onStarted,
  onStepChange,
}: {
  engineName: string;
  onStarted: () => Promise<void>;
  onStepChange: (step: InstallationStep) => void;
}) {
  const [state, actions] = useEngineSettingsState();
  useCheckAgainWhenDone(state.installationStep, onStarted);
  useEffect(() => {
    onStepChange(state.installationStep);
  }, [state.installationStep, onStepChange]);
  const isStarting = BUSY_STEPS.includes(state.installationStep);

  return (
    <div className="space-y-6">
      <Actions>
        <Button onClick={actions.handleStartEngine} disabled={isStarting}>
          {isStarting ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 mr-2" aria-hidden="true" />
          )}
          {isStarting ? 'Starting...' : `Start ${engineName}`}
        </Button>
        <EngineSettingsLink />
      </Actions>
      {state.installationStep !== 'idle' && (
        <InstallationProgress
          operation={state.installationOperation}
          step={state.installationStep}
          progress={state.installationProgress}
          error={state.error}
          onRetry={actions.handleRetry}
        />
      )}
    </div>
  );
}
