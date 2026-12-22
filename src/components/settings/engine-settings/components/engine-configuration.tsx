import { Button } from '../../../ui/button';
import { RefreshCw } from 'lucide-react';
import {
  BinaryInstallPlan,
  ChangeColimaVmSetting,
  ColimaVm,
  ColimaVmSettingsChanges,
  ConnectedEngine,
  InstallationOperation,
  InstallationStep,
  InstallationMethod,
  InstallationProgress as InstallationProgressType,
  ColimaEngineStopProgressType,
  StopStep,
} from '../types';
import { Callout } from '../../../ui/callout';
import { ColimaInstallation } from './colima-installation';
import { VmResources } from './vm-resources';
import { EngineActions, EngineProgress } from './engine-actions';
import { StartEnginePrompt } from './start-engine-prompt';
import { DockerContextNotice } from './docker-context-notice';
import { colimaStartEffect } from './colima-start-effect';
import { colimaName } from '../../../engine/engine-diagnosis';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '../../settings-section';
import { LoadingSpinner } from '../../../ui/loading-spinner';
import { OperatingSystem } from '../../../../types/engine-status';

const MANAGED_ON_MACOS_ONLY =
  'Installing and running Colima from Nookat is available on macOS only for now.';

function enginesNookatUses(operatingSystem: OperatingSystem | null): string {
  switch (operatingSystem) {
    case 'windows':
      return 'Nookat connects to the engine you run yourself, such as Docker Desktop, Rancher Desktop or Podman Desktop with Docker compatibility turned on. It finds the engine through DOCKER_HOST, your Docker context or the default Docker pipe, so start, stop and configure it in that app.';
    case 'linux':
      return 'Nookat connects to the engine you run yourself, such as Docker Engine, Docker Desktop or Rancher Desktop. It finds the engine through DOCKER_HOST, your Docker context or /var/run/docker.sock, so start, stop and configure it with the tool you installed it with.';
    default:
      return 'Nookat connects to the engine you run yourself, through DOCKER_HOST, your Docker context or the default Docker socket.';
  }
}

function colimaStatusMessage(
  isEngineRunning: boolean,
  otherEngine: ConnectedEngine | null,
  activatesDockerContext: boolean
) {
  if (isEngineRunning) {
    return 'Colima is running.';
  }
  if (otherEngine) {
    return `Colima is installed but not running. ${colimaStartEffect(otherEngine.name, activatesDockerContext)}`;
  }
  return 'Colima is installed but the engine is not running. Start the engine to begin using Docker.';
}

interface EngineConfigurationProps {
  actionsInHeader: boolean;
  colimaSupported: boolean | null;
  colimaSupportError: string | null;
  onRetrySupportCheck: () => void;
  colimaAvailable: boolean | null;
  colimaVm: ColimaVm | null;
  colimaVmError: string | null;
  onRetryColimaVm: () => void;
  changes: ColimaVmSettingsChanges;
  onChangeSetting: ChangeColimaVmSetting;
  onStartEngine: () => void;
  onRestartEngine: () => void;
  isInstalling: boolean;
  isRestarting: boolean;
  isEngineRunning: boolean;
  installationOperation: InstallationOperation;
  installationStep: InstallationStep;
  stopStep: StopStep;
  installationProgress: InstallationProgressType;
  stopProgress: ColimaEngineStopProgressType;
  error: string | null;
  onRetry?: () => void;
  method: InstallationMethod;
  onMethodChange: (method: InstallationMethod) => void;
  homebrewAvailable: boolean | null;
  binaryInstallPlan: BinaryInstallPlan | null;
  binaryInstallPlanError: string | null;
  onInstall: () => void;
  onStopEngine: () => void;
  startPromptOpen: boolean;
  onStartFromPrompt: () => void;
  onDismissStartPrompt: () => void;
  isSwitchingDockerContext: boolean;
  dockerContextError: string | null;
  onSwitchDockerToColima: () => void;
  otherEngine: ConnectedEngine | null;
  operatingSystem: OperatingSystem | null;
}

export function EngineConfiguration({
  actionsInHeader,
  colimaSupported,
  colimaSupportError,
  onRetrySupportCheck,
  colimaAvailable,
  colimaVm,
  colimaVmError,
  onRetryColimaVm,
  changes,
  onChangeSetting,
  onStartEngine,
  onRestartEngine,
  isInstalling,
  isRestarting,
  isEngineRunning,
  installationOperation,
  installationStep,
  stopStep,
  installationProgress,
  stopProgress,
  error,
  onRetry,
  method,
  onMethodChange,
  homebrewAvailable,
  binaryInstallPlan,
  binaryInstallPlanError,
  onInstall,
  onStopEngine,
  startPromptOpen,
  onStartFromPrompt,
  onDismissStartPrompt,
  isSwitchingDockerContext,
  dockerContextError,
  onSwitchDockerToColima,
  otherEngine,
  operatingSystem,
}: EngineConfigurationProps) {
  if (colimaSupported === false) {
    return (
      <Callout tone="info" title="Nookat uses the engine you run">
        {enginesNookatUses(operatingSystem)} {MANAGED_ON_MACOS_ONLY}
      </Callout>
    );
  }

  if (colimaSupportError) {
    return (
      <div className="space-y-3">
        <Callout
          tone="danger"
          title="Could not determine engine support for this platform"
        >
          {colimaSupportError}
        </Callout>
        <Button onClick={onRetrySupportCheck} variant="outline" size="sm">
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    );
  }

  const isEngineSetupUnknown =
    colimaSupported === null || colimaAvailable === null;
  if (isEngineSetupUnknown) {
    return (
      <LoadingSpinner message="Checking engine setup..." className="py-8" />
    );
  }

  if (!colimaAvailable) {
    return (
      <ColimaInstallation
        method={method}
        onMethodChange={onMethodChange}
        homebrewAvailable={homebrewAvailable}
        binaryInstallPlan={binaryInstallPlan}
        binaryInstallPlanError={binaryInstallPlanError}
        installationOperation={installationOperation}
        installationStep={installationStep}
        installationProgress={installationProgress}
        isInstalling={isInstalling}
        error={error}
        onRetry={onRetry}
        onInstall={onInstall}
      />
    );
  }

  if (colimaVmError) {
    return (
      <div className="space-y-3">
        <Callout tone="danger" title="Could not read the Colima profile">
          {colimaVmError}
        </Callout>
        <Button onClick={onRetryColimaVm} variant="outline" size="sm">
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    );
  }

  if (!colimaVm) {
    return (
      <LoadingSpinner
        message="Reading the Colima profile..."
        className="py-8"
      />
    );
  }

  const isStopping = stopStep === 'stopping-vm';
  const activatesDockerContext = colimaVm.profile.activates_docker_context;

  return (
    <>
      {!actionsInHeader && (
        <div className="space-y-3">
          <SettingsGroup>
            <SettingsRow
              label={colimaName(colimaVm.profile.name)}
              description={colimaStatusMessage(
                isEngineRunning,
                otherEngine,
                activatesDockerContext
              )}
            >
              <EngineActions
                isEngineRunning={isEngineRunning}
                isBusy={isInstalling || isStopping}
                isStopping={isStopping}
                isRestarting={isRestarting}
                onStartEngine={onStartEngine}
                onStopEngine={onStopEngine}
                onRestartEngine={onRestartEngine}
              />
            </SettingsRow>
          </SettingsGroup>
          <EngineProgress
            installationOperation={installationOperation}
            installationStep={installationStep}
            installationProgress={installationProgress}
            stopStep={stopStep}
            stopProgress={stopProgress}
            error={error}
            onRetry={onRetry}
          />
        </div>
      )}
      <VmResources
        vm={colimaVm}
        changes={changes}
        onChangeSetting={onChangeSetting}
        isEngineRunning={isEngineRunning}
        isBusy={isInstalling || isStopping}
        onRestartEngine={onRestartEngine}
      />
      {isEngineRunning && colimaVm.docker_context && (
        <SettingsSection title="Terminal">
          <DockerContextNotice
            context={colimaVm.docker_context}
            isSwitching={isSwitchingDockerContext}
            error={dockerContextError}
            onSwitchToColima={onSwitchDockerToColima}
            otherEngine={otherEngine}
          />
        </SettingsSection>
      )}
      <StartEnginePrompt
        open={startPromptOpen && !isEngineRunning}
        otherEngineName={otherEngine?.name ?? null}
        activatesDockerContext={activatesDockerContext}
        onStart={onStartFromPrompt}
        onDismiss={onDismissStartPrompt}
      />
    </>
  );
}
