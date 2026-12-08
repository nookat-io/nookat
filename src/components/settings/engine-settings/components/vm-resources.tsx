import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select';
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
  ColimaVm,
  ColimaVmSettingsChanges,
} from '../types';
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
}

function profileDescription(profile: ColimaProfile, isEngineRunning: boolean) {
  const name = `Colima profile "${profile.name}"`;
  if (isEngineRunning) {
    return `${name} is running. Stop the engine to change its resources.`;
  }
  if (profile.status === 'Missing') {
    return `${name} does not exist yet. Start the engine to create it with these resources.`;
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
}: VmResourcesProps) {
  const { profile, host } = vm;
  const settings = { ...profile.settings, ...changes };
  const profileExists = profile.status !== 'Missing';
  const isLocked = isEngineRunning || isBusy;
  const hostMemoryGib = Math.floor(host.memory_gib);

  return (
    <SettingsSection
      title="VM resources"
      description={profileDescription(profile, isEngineRunning)}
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
            profileExists
              ? 'Set when the profile was created'
              : 'Fixed once the profile exists'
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
    </SettingsSection>
  );
}
