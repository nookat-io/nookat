import { Fragment, ReactNode, useEffect } from 'react';
import { useEngineStatus } from '../../../hooks/use-engine-status';
import { useEngineState } from '../../../hooks/use-engine-state';
import { Layers, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  useEngineOptions,
  useEngineRemoval,
  useEngineSettingsState,
} from './hooks';
import { CollapsibleSection } from './collapsible-section';
import { isSetupGoingOn, visibleSections } from './engine-options';
import { EngineStatusSection } from './engine-status-section';
import {
  EngineActions,
  EngineChoiceSection,
  EngineConfiguration,
  EngineHeader,
  EngineLicenses,
  EngineProgress,
  EngineRemovalSection,
} from './components';
import { EngineHeaderStatus } from './components/engine-header';
import { Callout } from '../../ui/callout';
import { LoadingSpinner } from '../../ui/loading-spinner';
import { StatusTone } from '../../ui/status-badge';
import { ColimaVm, EngineConnection, InstallationOperation } from './types';
import {
  diagnoseEngine,
  EngineDiagnosis,
  EngineTone,
  managedEngineName,
} from '../../engine/engine-diagnosis';
import { NookatEngineSetup } from '../../engine/nookat-engine-setup';
import { useEngineSetup } from '../../engine/use-engine-setup';
import { EngineChoice } from '../../../types/config';
import { TerminalSettings } from '../terminal-settings';

const ENGINE_STATUS_TONES: Record<EngineTone, StatusTone> = {
  ok: 'running',
  warning: 'paused',
  error: 'error',
  neutral: 'stopped',
};

const OPERATION_LABELS: Record<InstallationOperation, string> = {
  start: 'Starting',
  restart: 'Restarting',
};

function engineName(
  connection: EngineConnection,
  managedColimaVm: ColimaVm | null
): string {
  if (connection.kind === 'connected') {
    return connection.engine.name;
  }
  if (managedColimaVm) {
    const { choice, name } = managedColimaVm.profile;
    return managedEngineName(choice, name);
  }
  return 'Container engine';
}

function engineStatus(
  diagnosis: EngineDiagnosis,
  operation: InstallationOperation | 'stop' | null
): EngineHeaderStatus {
  if (operation === 'stop') {
    return { tone: 'transitioning', label: 'Stopping' };
  }
  if (operation) {
    return { tone: 'transitioning', label: OPERATION_LABELS[operation] };
  }
  return { tone: ENGINE_STATUS_TONES[diagnosis.tone], label: diagnosis.label };
}

function endpointSegments(address: string): string[] {
  return address.match(/[^/]*\/+|[^/]+$/g) ?? [address];
}

function Endpoint({ address }: { address: string }) {
  return (
    <code className="font-mono text-xs break-words">
      {endpointSegments(address).map((segment, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {segment}
        </Fragment>
      ))}
    </code>
  );
}

function connectedEndpoint(
  connection: EngineConnection
): string | null | undefined {
  if (connection.kind === 'checking') {
    return undefined;
  }
  return connection.kind === 'connected' ? connection.engine.endpoint : null;
}

const Description = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

function ConnectionDescription({
  connection,
  unreachableBecause,
  onRetry,
}: {
  connection: EngineConnection;
  unreachableBecause: string | null;
  onRetry: () => void;
}) {
  switch (connection.kind) {
    case 'checking':
      return (
        <Description>Checking which engine Nookat is connected to</Description>
      );
    case 'disconnected':
      return (
        <Description>
          Nookat is not connected to an engine
          {unreachableBecause && `. ${unreachableBecause}.`}
        </Description>
      );
    case 'unidentified':
      return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-sm text-muted-foreground break-words">
            Nookat could not tell which engine it is connected to:{' '}
            {connection.error}
          </p>
          <Button onClick={onRetry} variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </div>
      );
    case 'connected':
      return (
        <Description>
          Nookat is connected through{' '}
          <Endpoint address={connection.engine.endpoint} />
        </Description>
      );
  }
}

export function EngineSettings() {
  const { isChecking, status, refetch, colimaManaged, operatingSystem } =
    useEngineStatus();
  const diagnosis = diagnoseEngine(status, {
    isChecking,
    colimaManaged,
    operatingSystem,
  });
  const unreachableBecause =
    typeof status === 'object' && 'Unreachable' in status
      ? diagnosis.title
      : null;
  const { engineState } = useEngineState();
  const [state, actions] = useEngineSettingsState();
  const engineOptions = useEngineOptions(
    connectedEndpoint(state.engineConnection)
  );
  const readTheEngineAgain = () => {
    refetch();
    actions.readColimaAgain();
  };
  const engineSetup = useEngineSetup(forget => {
    forget();
    readTheEngineAgain();
    engineOptions.showNookatEngineInUse();
  }, status);
  const showTheDetectedEngine = () => {
    engineSetup.forget();
    readTheEngineAgain();
  };
  const setupFailed = engineSetup.setup?.status === 'Failed';
  const { readAgain: readOptionsAgain } = engineOptions;
  useEffect(() => {
    if (setupFailed) {
      readOptionsAgain();
    }
  }, [setupFailed, readOptionsAgain]);
  const engineRemoval = useEngineRemoval({
    onSetupStarted: engineSetup.show,
    onRemoved: () => {
      showTheDetectedEngine();
      readOptionsAgain();
    },
  });
  const setUpNookatEngine = () => {
    engineOptions.dismissFailure();
    return engineSetup.start();
  };

  const isEngineRunning = state.colimaVm?.profile.status === 'Running';
  const isInstalling =
    state.installationStep === 'starting-vm' ||
    state.installationStep === 'restarting' ||
    state.installationStep === 'validating';
  const isStopping = state.stopStep === 'stopping-vm';
  const isRestarting =
    state.installationOperation === 'restart' && isInstalling;

  const { engineConnection } = state;
  const isColimaSupportKnown =
    state.colimaSupported !== null || state.colimaSupportError !== null;
  const otherEngine =
    state.colimaSupported === true &&
    engineConnection.kind === 'connected' &&
    !engineConnection.engine.is_managed_colima
      ? engineConnection.engine
      : null;
  const showsEngineConfiguration =
    engineConnection.kind !== 'checking' && isColimaSupportKnown;
  const reachesColimaOrNothing =
    engineConnection.kind === 'disconnected' ||
    (engineConnection.kind === 'connected' &&
      engineConnection.engine.is_managed_colima);
  const sections = visibleSections({
    options: engineOptions.options,
    optionsAreUnreadable: engineOptions.readError !== null,
    colimaIsSupported: state.colimaSupported === true,
    colimaIsMissing:
      showsEngineConfiguration &&
      state.colimaSupported === true &&
      state.colimaAvailable === false,
    usesOtherEngine: otherEngine !== null,
    setupGoesOn: isSetupGoingOn(engineSetup),
    setupIsRunning: engineSetup.isBusy,
    diagnosis: diagnosis.kind,
  });
  const usesNookatEngine =
    engineOptions.options?.choice === EngineChoice.NookatEngine;
  const isEngineBusy =
    engineSetup.isBusy ||
    isInstalling ||
    isStopping ||
    engineRemoval.operation !== null;
  const detectedEngineInUse =
    engineOptions.options?.choice === EngineChoice.DetectedEngine
      ? engineOptions.options.detected_engine
      : null;
  const managedColimaVm =
    showsEngineConfiguration &&
    sections.configuration &&
    reachesColimaOrNothing &&
    state.colimaSupported === true &&
    state.colimaAvailable === true &&
    state.colimaVmError === null
      ? state.colimaVm
      : null;
  const runningOperation = otherEngine
    ? null
    : isStopping
      ? 'stop'
      : isInstalling
        ? state.installationOperation
        : null;

  if (isChecking) {
    return (
      <LoadingSpinner message="Checking engine status..." className="py-8" />
    );
  }

  const configuration = (
    <EngineConfiguration
      actionsInHeader={managedColimaVm !== null}
      colimaSupported={state.colimaSupported}
      colimaSupportError={state.colimaSupportError}
      onRetrySupportCheck={actions.checkColimaSupport}
      colimaAvailable={state.colimaAvailable}
      colimaVm={state.colimaVm}
      colimaVmError={state.colimaVmError}
      onRetryColimaVm={actions.fetchColimaVm}
      changes={state.changes}
      onChangeSetting={actions.changeSetting}
      onStartEngine={actions.handleStartEngine}
      onRestartEngine={actions.handleRestartEngine}
      isInstalling={isInstalling}
      isRestarting={isRestarting}
      isEngineRunning={isEngineRunning}
      installationOperation={state.installationOperation}
      installationStep={state.installationStep}
      stopStep={state.stopStep}
      installationProgress={state.installationProgress}
      stopProgress={state.stopProgress}
      error={state.error}
      onRetry={actions.handleRetry}
      onStopEngine={actions.handleStopEngine}
      isSwitchingDockerContext={state.isSwitchingDockerContext}
      dockerContextError={state.dockerContextError}
      onSwitchDockerToColima={actions.switchDockerToColima}
      otherEngine={otherEngine}
      operatingSystem={operatingSystem}
    />
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <EngineHeader
          name={engineName(engineConnection, managedColimaVm)}
          status={engineStatus(diagnosis, runningOperation)}
          description={
            <ConnectionDescription
              connection={engineConnection}
              unreachableBecause={unreachableBecause}
              onRetry={actions.fetchEngineDetails}
            />
          }
          actions={
            managedColimaVm && (
              <EngineActions
                isEngineRunning={isEngineRunning}
                isBusy={isEngineBusy}
                isStopping={isStopping}
                isRestarting={isRestarting}
                onStartEngine={actions.handleStartEngine}
                onStopEngine={actions.handleStopEngine}
                onRestartEngine={actions.handleRestartEngine}
              />
            )
          }
        />
        {managedColimaVm && (
          <EngineProgress
            installationOperation={state.installationOperation}
            installationStep={state.installationStep}
            installationProgress={state.installationProgress}
            stopStep={state.stopStep}
            stopProgress={state.stopProgress}
            error={state.error}
            onRetry={actions.handleRetry}
          />
        )}
      </div>

      <EngineStatusSection
        dockerInfo={state.dockerInfo}
        engineState={engineState}
      />

      {sections.choice && (
        <EngineChoiceSection
          control={engineOptions}
          isEngineBusy={isEngineBusy}
          isSetupVisible={sections.setup}
          onSetUpNookatEngine={setUpNookatEngine}
          onSwitchedToDetectedEngine={showTheDetectedEngine}
        />
      )}

      {sections.setup && (
        <NookatEngineSetup
          {...engineSetup}
          isBusy={engineSetup.isBusy || engineRemoval.operation === 'reset'}
          start={setUpNookatEngine}
          wayBack={
            detectedEngineInUse
              ? {
                  engineName: detectedEngineInUse.name,
                  isPending: engineOptions.operation === 'switch',
                  onStay: () =>
                    engineOptions.stayOnDetectedEngine(showTheDetectedEngine),
                }
              : undefined
          }
        />
      )}

      {showsEngineConfiguration &&
        sections.configuration &&
        !otherEngine &&
        configuration}

      {sections.configuration && otherEngine && state.colimaAvailable && (
        <CollapsibleSection
          title={`Use Colima instead of ${otherEngine.name}`}
          isOpen={state.showEngineConfig}
          onToggle={() => actions.setShowEngineConfig(!state.showEngineConfig)}
        >
          <Callout tone="info" icon={Layers} title="Colima is a second engine">
            Nookat uses {otherEngine.name}. Colima runs its own Linux VM next to
            it, with its own CPU, memory and disk.
          </Callout>
          {configuration}
        </CollapsibleSection>
      )}

      {showsEngineConfiguration && (
        <TerminalSettings
          engineEndpoint={
            engineConnection.kind === 'connected'
              ? engineConnection.engine.endpoint
              : null
          }
        />
      )}

      {sections.removal && (
        <EngineRemovalSection
          control={engineRemoval}
          isInUse={usesNookatEngine}
          contents={
            usesNookatEngine && diagnosis.kind === 'running'
              ? engineState
              : null
          }
          otherEngineName={engineOptions.options?.detected_engine?.name ?? null}
          isEngineBusy={isEngineBusy}
        />
      )}

      <EngineLicenses />
    </div>
  );
}
