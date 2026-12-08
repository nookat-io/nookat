import { Button } from '../../../ui/button';
import { Info, AlertTriangle, RefreshCw } from 'lucide-react';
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
import { InfoBanner } from './info-banner';
import { ColimaInstallation } from './colima-installation';
import { VmResourcesCard } from './vm-resources-card';
import { EngineActionsCard } from './engine-actions-card';
import { StartEnginePrompt } from './start-engine-prompt';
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

interface EngineConfigurationProps {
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
  isInstalling: boolean;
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
  isInstalling,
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
      <InfoBanner
        icon={Info}
        title="Nookat uses the engine you run"
        message={`${enginesNookatUses(operatingSystem)} ${MANAGED_ON_MACOS_ONLY}`}
      />
    );
  }

  if (colimaSupportError) {
    return (
      <div className="space-y-3">
        <InfoBanner
          icon={AlertTriangle}
          title="Could not determine engine support for this platform"
          message={colimaSupportError}
          variant="error"
        />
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
        <InfoBanner
          icon={AlertTriangle}
          title="Could not read the Colima profile"
          message={colimaVmError}
          variant="error"
        />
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

  return (
    <div className="space-y-6">
      <VmResourcesCard
        vm={colimaVm}
        changes={changes}
        onChangeSetting={onChangeSetting}
        isEngineRunning={isEngineRunning}
        isBusy={isInstalling || isStopping}
      />
      <EngineActionsCard
        isEngineRunning={isEngineRunning}
        isInstalling={isInstalling}
        installationOperation={installationOperation}
        installationStep={installationStep}
        installationProgress={installationProgress}
        stopStep={stopStep}
        stopProgress={stopProgress}
        error={error}
        onRetry={onRetry}
        onStartEngine={onStartEngine}
        onStopEngine={onStopEngine}
        dockerContext={colimaVm.docker_context}
        isSwitchingDockerContext={isSwitchingDockerContext}
        dockerContextError={dockerContextError}
        onSwitchDockerToColima={onSwitchDockerToColima}
        otherEngine={otherEngine}
        activatesDockerContext={colimaVm.profile.activates_docker_context}
      />
      <StartEnginePrompt
        open={startPromptOpen && !isEngineRunning}
        otherEngineName={otherEngine?.name ?? null}
        activatesDockerContext={colimaVm.profile.activates_docker_context}
        onStart={onStartFromPrompt}
        onDismiss={onDismissStartPrompt}
      />
    </div>
  );
}
