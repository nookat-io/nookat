import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select';
import { RotateCw } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Callout } from '../../../ui/callout';
import { Switch } from '../../../ui/switch';
import {
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '../../settings-section';
import { settingDescriptionId } from '../../setting-description-id';
import {
  ChangeColimaVmSetting,
  ColimaArchitecture,
  ColimaProfile,
  ColimaProfileStatus,
  ColimaVm,
  ColimaVmSettingsChanges,
} from '../types';
import { EngineChoice } from '../../../../types/config';
import { NOOKAT_ENGINE_NAME } from '../engine-options';
import { ResourceInput } from './resource-input';
import { PerformanceWarnings } from './performance-warnings';

const MINIMUM_MEMORY_GIB = 2;
const MINIMUM_DISK_GIB = 20;
const MAXIMUM_DISK_GIB = 1000;

const ARCHITECTURE_LABELS: Record<ColimaArchitecture, string> = {
  aarch64: 'ARM64',
  x86_64: 'x86_64',
};

const ARCHITECTURES: ColimaArchitecture[] = ['aarch64', 'x86_64'];

interface VmResourcesProps {
  vm: ColimaVm;
  changes: ColimaVmSettingsChanges;
  onChangeSetting: ChangeColimaVmSetting;
  isEngineRunning: boolean;
  isBusy: boolean;
  onRestartEngine: () => void;
}

interface VmTexts {
  name: string;
  isMissing: string;
  architectureIsSet: string;
  architectureIsOpen: string;
}

function vmTexts({ choice, name }: ColimaProfile): VmTexts {
  if (choice === EngineChoice.NookatEngine) {
    return {
      name: NOOKAT_ENGINE_NAME,
      isMissing: 'has no virtual machine yet',
      architectureIsSet: 'Set when the virtual machine was created',
      architectureIsOpen: 'Fixed once the virtual machine exists',
    };
  }
  return {
    name: `Colima profile "${name}"`,
    isMissing: 'does not exist yet',
    architectureIsSet: 'Set when the profile was created',
    architectureIsOpen: 'Fixed once the profile exists',
  };
}

function vmDescription(
  { name, isMissing }: VmTexts,
  status: ColimaProfileStatus,
  isEngineRunning: boolean
) {
  if (isEngineRunning) {
    return `${name} is running. Changes apply when the engine restarts.`;
  }
  if (status === 'Missing') {
    return `${name} ${isMissing}. Start the engine to create it with these resources.`;
  }
  return `${name} is stopped. Changes apply when the engine starts.`;
}

function diskDescription(profile: ColimaProfile) {
  if (profile.status === 'Missing') {
    return `At least ${MINIMUM_DISK_GIB} GB`;
  }
  return `Can grow from ${profile.settings.disk_gib} GB, but not shrink`;
}

export function VmResources({
  vm,
  changes,
  onChangeSetting,
  isEngineRunning,
  isBusy,
  onRestartEngine,
}: VmResourcesProps) {
  const { profile, host } = vm;
  const texts = vmTexts(profile);
  const settings = { ...profile.settings, ...changes };
  const profileExists = profile.status !== 'Missing';
  const isLocked = isBusy;
  const waitsForRestart = isEngineRunning && Object.keys(changes).length > 0;
  const hostMemoryGib = Math.floor(host.memory_gib);

  return (
    <SettingsSection
      title="VM resources"
      description={vmDescription(texts, profile.status, isEngineRunning)}
    >
      <PerformanceWarnings warnings={vm.warnings} host={host} />
      <SettingsGroup>
        <SettingsRow
          label="CPU cores"
          description={`Up to ${host.cpus} on this Mac`}
          controlId="cpu"
        >
          <ResourceInput
            id="cpu"
            describedBy={settingDescriptionId('cpu')}
            value={settings.cpus}
            min={1}
            max={host.cpus}
            onChange={value => onChangeSetting('cpus', value)}
            disabled={isLocked}
          />
        </SettingsRow>
        <SettingsRow
          label="Memory (GB)"
          description={`Up to ${hostMemoryGib} GB on this Mac`}
          controlId="memory"
        >
          <ResourceInput
            id="memory"
            describedBy={settingDescriptionId('memory')}
            value={settings.memory_gib}
            min={MINIMUM_MEMORY_GIB}
            max={hostMemoryGib}
            onChange={value => onChangeSetting('memory_gib', value)}
            disabled={isLocked}
          />
        </SettingsRow>
        <SettingsRow
          label="Disk (GB)"
          description={diskDescription(profile)}
          controlId="disk"
        >
          <ResourceInput
            id="disk"
            describedBy={settingDescriptionId('disk')}
            value={settings.disk_gib}
            min={profileExists ? profile.settings.disk_gib : MINIMUM_DISK_GIB}
            max={Math.max(MAXIMUM_DISK_GIB, profile.settings.disk_gib)}
            onChange={value => onChangeSetting('disk_gib', value)}
            disabled={isLocked}
          />
        </SettingsRow>
        <SettingsRow
          label="Architecture"
          description={
            profileExists ? texts.architectureIsSet : texts.architectureIsOpen
          }
          controlId="architecture"
        >
          <Select
            value={settings.architecture}
            onValueChange={value => {
              const architecture = ARCHITECTURES.find(arch => arch === value);
              if (architecture) {
                onChangeSetting('architecture', architecture);
              }
            }}
            disabled={isLocked || profileExists}
          >
            <SelectTrigger
              id="architecture"
              aria-describedby={settingDescriptionId('architecture')}
              className="w-32"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ARCHITECTURES.map(architecture => (
                <SelectItem key={architecture} value={architecture}>
                  {ARCHITECTURE_LABELS[architecture]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          label="Propagate file changes (hot reload)"
          description="Lets file watchers in containers, such as Vite, webpack or nodemon, see edits made on your Mac. Bulk writes to mounted folders get about 20% slower."
          controlId="mount-inotify"
        >
          <Switch
            id="mount-inotify"
            aria-describedby={settingDescriptionId('mount-inotify')}
            checked={settings.mount_inotify}
            onCheckedChange={checked =>
              onChangeSetting('mount_inotify', checked)
            }
            disabled={isLocked}
          />
        </SettingsRow>
      </SettingsGroup>
      {waitsForRestart && (
        <Callout tone="info" title="Restart the engine to apply these changes">
          <p>
            Restarting stops every running container. Containers with the always
            or unless-stopped restart policy start again with the engine.
          </p>
          <Button
            className="mt-3"
            variant="outline"
            size="sm"
            onClick={onRestartEngine}
            disabled={isBusy}
          >
            <RotateCw className="h-4 w-4 mr-2" aria-hidden="true" />
            Restart Engine
          </Button>
        </Callout>
      )}
    </SettingsSection>
  );
}
