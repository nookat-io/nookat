import { ReactNode, Ref, useId, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useReturnFocus } from '../../../../hooks/use-return-focus';
import { EngineChoice } from '../../../../types/config';
import {
  DetectedEngineState,
  EngineOptions,
  NookatEngineState,
} from '../../../../types/engine-options';
import { Button } from '../../../ui/button';
import { Callout } from '../../../ui/callout';
import { Label } from '../../../ui/label';
import { LoadingSpinner } from '../../../ui/loading-spinner';
import { RadioGroup, RadioGroupItem } from '../../../ui/radio-group';
import { StatusBadge, StatusTone } from '../../../ui/status-badge';
import { settingDescriptionId } from '../../setting-description-id';
import { SettingsSection } from '../../settings-section';
import { NOOKAT_ENGINE_NAME, runningUnusedEngine } from '../engine-options';
import { EngineOptionsControl } from '../hooks/use-engine-options';
import { EngineSwitchDialog } from './engine-switch-dialog';
import { RunningEngineNote } from './running-engine-note';

type EngineState = NookatEngineState | DetectedEngineState;

const STATE_BADGES: Record<EngineState, { tone: StatusTone; label: string }> = {
  Running: { tone: 'running', label: 'Running' },
  Stopped: { tone: 'stopped', label: 'Not running' },
  NotAnswering: { tone: 'error', label: 'Not answering' },
  NotSetUp: { tone: 'stopped', label: 'Not set up' },
};

interface EngineChoiceSectionProps {
  control: EngineOptionsControl;
  isEngineBusy: boolean;
  isSetupVisible: boolean;
  onSetUpNookatEngine: () => void;
  onSwitchedToDetectedEngine: () => void;
}

export function EngineChoiceSection({
  control,
  ...rest
}: EngineChoiceSectionProps) {
  const { options, readError, retry } = control;

  if (!options && !readError) {
    return (
      <LoadingSpinner
        message="Checking the engines on this Mac..."
        className="py-8"
      />
    );
  }

  return (
    <SettingsSection
      title="Choose the engine"
      description="Nookat shows the containers, images, volumes and networks of one engine at a time."
    >
      {readError && (
        <Callout tone="danger" title="Could not check the engines on this Mac">
          <p className="wrap-anywhere">{readError}</p>
          <Button className="mt-3" onClick={retry} variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
            Retry
          </Button>
        </Callout>
      )}
      {options && <Options options={options} control={control} {...rest} />}
    </SettingsSection>
  );
}

function Options({
  options,
  control,
  isEngineBusy,
  isSetupVisible,
  onSetUpNookatEngine,
  onSwitchedToDetectedEngine,
}: EngineChoiceSectionProps & { options: EngineOptions }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [engineInUseRef, returnFocusToEngineInUse] =
    useReturnFocus<HTMLButtonElement>();
  const { operation, failure, switchToDetectedEngine, stopUnusedEngine } =
    control;
  const {
    choice,
    nookat_engine: nookatEngine,
    detected_engine: detectedEngine,
  } = options;
  if (isConfirming && !detectedEngine) {
    setIsConfirming(false);
  }
  const usesNookatEngine = choice === EngineChoice.NookatEngine;
  const isDisabled = isEngineBusy || operation !== null;
  const runningEngine = isSetupVisible ? null : runningUnusedEngine(options);
  const failureStillMatters =
    failure?.operation === 'switch' || runningEngine !== null;

  const switchEngine = (detectedName: string) => {
    setIsConfirming(false);
    if (usesNookatEngine) {
      switchToDetectedEngine(detectedName, onSwitchedToDetectedEngine);
    } else {
      onSetUpNookatEngine();
    }
  };

  return (
    <>
      <RadioGroup
        aria-label="Choose the engine"
        value={choice}
        onValueChange={() => setIsConfirming(true)}
        disabled={isDisabled}
        className="gap-0 divide-y rounded-lg border bg-card"
      >
        <Option
          value={EngineChoice.NookatEngine}
          name={NOOKAT_ENGINE_NAME}
          description="Docker in a small Linux virtual machine that only Nookat manages."
          state={usesNookatEngine ? null : nookatEngine.state}
          radioRef={usesNookatEngine ? engineInUseRef : undefined}
        />
        {detectedEngine ? (
          <Option
            value={EngineChoice.DetectedEngine}
            name={detectedEngine.name}
            description={
              <>
                Found on this Mac at{' '}
                <code className="font-mono text-xs wrap-anywhere">
                  {detectedEngine.endpoint}
                </code>
              </>
            }
            state={usesNookatEngine ? detectedEngine.state : null}
            radioRef={usesNookatEngine ? undefined : engineInUseRef}
          />
        ) : (
          <Option
            value={EngineChoice.DetectedEngine}
            name="Another engine"
            description="Nookat found no other engine on this Mac. Start Docker Desktop, OrbStack or Colima, and it appears here."
            state={null}
            isDisabled
          />
        )}
      </RadioGroup>
      {runningEngine && (
        <RunningEngineNote
          engine={runningEngine}
          isDisabled={isDisabled}
          isStopping={operation === 'stop'}
          onStop={() =>
            stopUnusedEngine(runningEngine.choice, runningEngine.name)
          }
        />
      )}
      {failure && failureStillMatters && (
        <Callout tone="danger" title={failure.title}>
          <p className="wrap-anywhere">{failure.reason}</p>
        </Callout>
      )}
      {detectedEngine && (
        <EngineSwitchDialog
          open={isConfirming}
          isToNookatEngine={!usesNookatEngine}
          nookatEngineState={nookatEngine.state}
          detectedEngine={detectedEngine}
          isDisabled={isDisabled}
          onConfirm={() => switchEngine(detectedEngine.name)}
          onCancel={() => setIsConfirming(false)}
          onCloseAutoFocus={returnFocusToEngineInUse}
        />
      )}
    </>
  );
}

function Option({
  value,
  name,
  description,
  state,
  isDisabled = false,
  radioRef,
}: {
  value: EngineChoice;
  name: string;
  description: ReactNode;
  state: EngineState | null;
  isDisabled?: boolean;
  radioRef?: Ref<HTMLButtonElement>;
}) {
  const id = useId();
  const stateId = `${id}-state`;
  const badge = state && STATE_BADGES[state];

  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <RadioGroupItem
        ref={radioRef}
        id={id}
        value={value}
        disabled={isDisabled}
        aria-describedby={
          badge
            ? `${settingDescriptionId(id)} ${stateId}`
            : settingDescriptionId(id)
        }
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <Label htmlFor={id}>{name}</Label>
        <p
          id={settingDescriptionId(id)}
          className="text-sm text-muted-foreground"
        >
          {description}
        </p>
      </div>
      {badge && (
        <span id={stateId} className="shrink-0">
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
        </span>
      )}
    </div>
  );
}
