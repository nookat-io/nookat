import { Download } from 'lucide-react';
import { Button } from '../../../ui/button';
import { RadioGroup } from '../../../ui/radio-group';
import { SettingsSection } from '../../settings-section';
import {
  BinaryInstallPlan,
  InstallationOperation,
  InstallationStep,
  InstallationMethod,
  InstallationProgress as InstallationProgressType,
} from '../types';
import { InstallationProgress } from './installation-progress';
import { InstallMethodOption } from './install-method-option';
import { Callout } from '../../../ui/callout';

const BYTES_PER_MB = 1_000_000;

const METHODS: InstallationMethod[] = ['homebrew', 'binary'];

interface ColimaInstallationProps {
  method: InstallationMethod;
  onMethodChange: (method: InstallationMethod) => void;
  homebrewAvailable: boolean | null;
  binaryInstallPlan: BinaryInstallPlan | null;
  binaryInstallPlanError: string | null;
  installationOperation: InstallationOperation;
  installationStep: InstallationStep;
  installationProgress: InstallationProgressType;
  isInstalling: boolean;
  error: string | null;
  onRetry?: () => void;
  onInstall: () => void;
}

function componentList(plan: BinaryInstallPlan) {
  const names = plan.components.map(
    component => `${component.name} ${component.version}`
  );
  const last = names.pop();
  return names.length > 0 ? `${names.join(', ')} and ${last}` : (last ?? '');
}

function megabytes(bytes: number) {
  return Math.ceil(bytes / BYTES_PER_MB);
}

function binaryDetails(plan: BinaryInstallPlan | null) {
  if (!plan) {
    return 'Downloads Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx from their official releases. No Homebrew needed.';
  }
  return `Downloads ${componentList(plan)} from their official releases and checks each SHA-256 digest. No Homebrew needed.`;
}

function whatWillBeInstalled(
  method: InstallationMethod,
  plan: BinaryInstallPlan | null
) {
  if (method === 'homebrew') {
    return 'Colima, Lima and the Docker CLI from Homebrew. Update them later with brew upgrade.';
  }
  if (!plan) {
    return 'Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx into a folder that Nookat owns in your home directory.';
  }
  return `${componentList(plan)} into ${plan.install_dir}. Downloads ${megabytes(plan.download_bytes)} MB and takes ${megabytes(plan.installed_bytes)} MB of disk space. To use colima, limactl and docker in a terminal too, add ${plan.bin_dir} to your PATH. This does not make Docker Compose and Docker Buildx available there.`;
}

export function ColimaInstallation({
  method,
  onMethodChange,
  homebrewAvailable,
  binaryInstallPlan,
  binaryInstallPlanError,
  installationOperation,
  installationStep,
  installationProgress,
  isInstalling,
  error,
  onRetry,
  onInstall,
}: ColimaInstallationProps) {
  const methodIsReady =
    method === 'homebrew'
      ? homebrewAvailable !== false
      : binaryInstallPlan !== null;
  const canInstall = !isInstalling && methodIsReady;

  return (
    <SettingsSection
      title="Install Colima"
      description="Nookat can install Colima, a free engine that runs Docker in a small Linux VM."
    >
      <RadioGroup
        aria-label="Installation method"
        value={method}
        onValueChange={value => {
          const chosen = METHODS.find(candidate => candidate === value);
          if (chosen) {
            onMethodChange(chosen);
          }
        }}
        className="grid grid-cols-2 gap-3"
      >
        <InstallMethodOption
          value="homebrew"
          title="Install via Homebrew"
          description="Recommended for most users"
          details="Uses Homebrew package manager for installation and updates"
          isSelected={method === 'homebrew'}
          isDisabled={homebrewAvailable === false}
          isChecking={homebrewAvailable === null}
          warning={
            homebrewAvailable === false
              ? 'Install Homebrew first or use Binary installation method'
              : undefined
          }
        />
        <InstallMethodOption
          value="binary"
          title="Binary Installation"
          description="Direct download and install"
          details={binaryDetails(binaryInstallPlan)}
          isSelected={method === 'binary'}
          isDisabled={binaryInstallPlanError !== null}
          isChecking={
            binaryInstallPlan === null && binaryInstallPlanError === null
          }
          warning={binaryInstallPlanError ?? undefined}
        />
      </RadioGroup>

      <Callout tone="info" title="What will be installed">
        {whatWillBeInstalled(method, binaryInstallPlan)}
      </Callout>

      {installationStep !== 'idle' && (
        <InstallationProgress
          operation={installationOperation}
          step={installationStep}
          progress={installationProgress}
          error={error}
          onRetry={onRetry}
        />
      )}

      <Button onClick={onInstall} disabled={!canInstall}>
        <Download className="h-4 w-4 mr-2" aria-hidden="true" />
        {isInstalling ? 'Installing...' : 'Install Colima'}
      </Button>
    </SettingsSection>
  );
}
