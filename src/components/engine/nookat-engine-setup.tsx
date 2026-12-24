import { useEffect, useId, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Download, Loader2 } from 'lucide-react';
import { EngineSetup, EngineSetupStep } from '../../types/engine-setup';
import { CollapsibleSection } from '../settings/engine-settings/collapsible-section';
import {
  componentList,
  megabytes,
  preciseMegabytes,
} from '../settings/engine-settings/components/binary-install-plan';
import { LogLines } from '../settings/engine-settings/components/log-lines';
import { BinaryInstallPlan } from '../settings/engine-settings/types';
import { SettingsSection } from '../settings/settings-section';
import { Button } from '../ui/button';
import { Callout } from '../ui/callout';
import { Progress } from '../ui/progress';
import { StatusBadge, StatusTone } from '../ui/status-badge';
import { EngineSetupControl } from './use-engine-setup';

type StepState = 'waiting' | 'running' | 'done' | 'failed';

const STEPS: { id: EngineSetupStep; title: string; whileRunning: string }[] = [
  {
    id: 'DownloadPrograms',
    title: 'Download the programs',
    whileRunning: 'Starting the download',
  },
  {
    id: 'InstallPrograms',
    title: 'Install the programs',
    whileRunning:
      'Unpacking the programs and checking that they run on this Mac',
  },
  {
    id: 'DownloadImage',
    title: 'Download the virtual machine image',
    whileRunning:
      'About 330 MB. This step cannot show a percentage and can take several minutes.',
  },
  {
    id: 'StartVm',
    title: 'Start the virtual machine',
    whileRunning:
      'Starting the virtual machine and waiting for Docker to answer',
  },
];

const STATE_BADGES: Record<StepState, { tone: StatusTone; label: string }> = {
  waiting: { tone: 'stopped', label: 'Waiting' },
  running: { tone: 'transitioning', label: 'In progress' },
  done: { tone: 'running', label: 'Done' },
  failed: { tone: 'error', label: 'Failed' },
};

function stepIndex(setup: EngineSetup): number {
  return STEPS.findIndex(({ id }) => id === setup.step);
}

function stateOfStep(index: number, setup: EngineSetup | null): StepState {
  if (!setup) {
    return 'waiting';
  }
  const current = stepIndex(setup);
  if (setup.status === 'Complete' || index < current) {
    return 'done';
  }
  if (index > current) {
    return 'waiting';
  }
  return setup.status === 'Failed' ? 'failed' : 'running';
}

function announcement(setup: EngineSetup | null): string {
  if (!setup) {
    return '';
  }
  if (setup.status === 'Complete') {
    return 'Nookat Engine is set up';
  }
  const index = stepIndex(setup);
  const step = `Step ${index + 1} of ${STEPS.length}`;
  return setup.status === 'Failed'
    ? `${step} failed: ${STEPS[index].title}`
    : `${step}: ${STEPS[index].title}`;
}

function whatWillBeInstalled(plan: BinaryInstallPlan | null): string {
  if (!plan) {
    return 'Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx, and a Linux virtual machine that only Nookat uses. Downloads the programs and a virtual machine image of about 330 MB.';
  }
  return `${componentList(plan)} into ${plan.install_dir}, and a Linux virtual machine that only Nookat uses. Downloads up to ${megabytes(plan.download_bytes)} MB of programs and a virtual machine image of about 330 MB.`;
}

function useBinaryInstallPlan(): BinaryInstallPlan | null {
  const [plan, setPlan] = useState<BinaryInstallPlan | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<BinaryInstallPlan>('get_binary_install_plan').then(
      described => {
        if (!cancelled) setPlan(described);
      },
      err => console.error('Error describing the engine setup:', err)
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return plan;
}

export function InstallationSummary() {
  return whatWillBeInstalled(useBinaryInstallPlan());
}

function StepProgress({
  setup,
  whileRunning,
  labelledBy,
}: {
  setup: EngineSetup;
  whileRunning: string;
  labelledBy: string;
}) {
  const { download } = setup;
  const percentage = download
    ? Math.floor(
        (download.received_bytes * 100) / Math.max(download.total_bytes, 1)
      )
    : null;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
        <p className="min-w-0 wrap-anywhere">
          {download
            ? `${download.component}, ${preciseMegabytes(download.received_bytes)} of ${preciseMegabytes(download.total_bytes)} MB`
            : whileRunning}
        </p>
        {percentage !== null && (
          <span className="shrink-0 tabular-nums">{percentage}%</span>
        )}
      </div>
      <Progress
        value={percentage}
        aria-labelledby={labelledBy}
        className="h-2"
      />
    </div>
  );
}

function SetupStep({
  index,
  setup,
}: {
  index: number;
  setup: EngineSetup | null;
}) {
  const titleId = useId();
  const { title, whileRunning } = STEPS[index];
  const state = stateOfStep(index, setup);
  const badge = STATE_BADGES[state];

  return (
    <li
      aria-current={state === 'running' ? 'step' : undefined}
      className="flex gap-3 px-4 py-3"
    >
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
        {index + 1}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <p id={titleId} className="min-w-0 text-sm font-medium">
            {title}
          </p>
          <StatusBadge tone={badge.tone} className="shrink-0">
            {badge.label}
          </StatusBadge>
        </div>
        {setup && state === 'running' && (
          <StepProgress
            setup={setup}
            whileRunning={whileRunning}
            labelledBy={titleId}
          />
        )}
        {setup && state === 'failed' && (
          <Callout
            tone="danger"
            title="This step did not finish"
            className="wrap-anywhere"
          >
            {setup.error ?? 'An unexpected error occurred'}
          </Callout>
        )}
      </div>
    </li>
  );
}

function buttonLabel(setup: EngineSetup | null, isBusy: boolean): string {
  if (isBusy) {
    return 'Setting up...';
  }
  return setup ? 'Continue setup' : 'Set up Nookat Engine';
}

interface NookatEngineSetupProps extends EngineSetupControl {
  wayBack?: {
    engineName: string;
    isPending: boolean;
    onStay: () => void;
  };
}

export function NookatEngineSetup({
  setup,
  isBusy,
  commandError,
  start,
  wayBack,
}: NookatEngineSetupProps) {
  const plan = useBinaryInstallPlan();
  const [showLogs, setShowLogs] = useState(false);
  const showsSteps = setup !== null || isBusy;
  const didNotFinish = setup?.status === 'Failed' || commandError !== null;

  return (
    <SettingsSection
      title="Nookat Engine"
      description="Nookat Engine runs Docker in a small Linux virtual machine that only Nookat manages. It does not change other engines or Docker settings on this Mac."
    >
      <p role="status" className="sr-only">
        {announcement(setup)}
      </p>

      {showsSteps ? (
        <ol
          aria-label="Setup steps"
          className="divide-y rounded-lg border bg-card"
        >
          {STEPS.map(({ id }, index) => (
            <SetupStep key={id} index={index} setup={setup} />
          ))}
        </ol>
      ) : (
        <Callout
          tone="info"
          title="What will be installed"
          className="wrap-anywhere"
        >
          {whatWillBeInstalled(plan)}
        </Callout>
      )}

      {setup?.status === 'Failed' && (
        <p className="text-sm text-muted-foreground">
          Finished steps are kept.
        </p>
      )}

      {commandError && (
        <Callout
          tone="danger"
          title="The setup did not start"
          className="wrap-anywhere"
        >
          {commandError}
        </Callout>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={start} disabled={isBusy || wayBack?.isPending}>
          {isBusy ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4 mr-2" aria-hidden="true" />
          )}
          {buttonLabel(setup, isBusy)}
        </Button>
        {wayBack && didNotFinish && !isBusy && (
          <Button
            variant="outline"
            onClick={wayBack.onStay}
            disabled={wayBack.isPending}
          >
            Stay on {wayBack.engineName}
          </Button>
        )}
      </div>

      {setup && setup.logs.length > 0 && (
        <CollapsibleSection
          title="Logs"
          isOpen={showLogs}
          onToggle={() => setShowLogs(!showLogs)}
        >
          <LogLines lines={setup.logs} />
        </CollapsibleSection>
      )}
    </SettingsSection>
  );
}
