import { Callout } from '../../ui/callout';
import { DockerInfo } from '../../../types/docker-info';
import { EngineState } from '../../../types/engine-state';
import { formatBytes } from '../../../utils/format';
import {
  containerStatistics,
  ContainerStatisticsCounts,
} from './container-statistics';
import { StatCard, InfoItem } from './components';
import { SettingsGroup, SettingsSection } from '../settings-section';

interface EngineStatusSectionProps {
  dockerInfo: DockerInfo | null;
  engineState: EngineState | null;
}

const dockerInfoStatistics = (
  dockerInfo: DockerInfo
): ContainerStatisticsCounts => ({
  running: dockerInfo.containers_running ?? 0,
  paused: dockerInfo.containers_paused ?? 0,
  stopped: dockerInfo.containers_stopped ?? 0,
  images: dockerInfo.images ?? 0,
});

const isSnapshotOfRunningEngine = (
  engineState: EngineState | null
): engineState is EngineState =>
  engineState !== null &&
  typeof engineState.engine_status === 'object' &&
  'Running' in engineState.engine_status;

const ContainerStatistics = ({
  dockerInfo,
  engineState,
}: {
  dockerInfo: DockerInfo;
  engineState: EngineState | null;
}) => {
  const counts = isSnapshotOfRunningEngine(engineState)
    ? containerStatistics(engineState)
    : dockerInfoStatistics(dockerInfo);

  return (
    <SettingsSection title="Containers">
      <dl className="grid grid-cols-4 gap-3">
        <StatCard value={counts.running} label="Running" tone="running" />
        <StatCard value={counts.paused} label="Paused" tone="paused" />
        <StatCard value={counts.stopped} label="Stopped" tone="stopped" />
        <StatCard value={counts.images} label="Images" />
      </dl>
    </SettingsSection>
  );
};

const SystemInformation = ({ dockerInfo }: { dockerInfo: DockerInfo }) => (
  <SettingsSection title="System">
    <SettingsGroup>
      <dl className="grid grid-cols-4 gap-x-6 gap-y-4 p-4">
        <InfoItem label="Engine version" value={dockerInfo.version} />
        <InfoItem label="API version" value={dockerInfo.api_version} />
        <InfoItem label="Storage driver" value={dockerInfo.driver} />
        <InfoItem label="Architecture" value={dockerInfo.architecture} />
        <InfoItem
          label="Operating system"
          value={dockerInfo.operating_system}
        />
        <InfoItem label="Kernel version" value={dockerInfo.kernel_version} />
        <InfoItem label="CPUs" value={dockerInfo.ncpu} />
        <InfoItem
          label="Memory"
          value={
            dockerInfo.mem_total === undefined
              ? undefined
              : formatBytes(dockerInfo.mem_total)
          }
        />
      </dl>
    </SettingsGroup>
  </SettingsSection>
);

const WarningsSection = ({ warnings }: { warnings: string[] }) => (
  <SettingsSection title="Warnings">
    <div className="space-y-2">
      {warnings.map((warning, index) => (
        <Callout key={index} tone="warning">
          {warning.replace(/^WARNING:\s*/i, '')}
        </Callout>
      ))}
    </div>
  </SettingsSection>
);

export const EngineStatusSection = ({
  dockerInfo,
  engineState,
}: EngineStatusSectionProps) => {
  if (!dockerInfo) {
    return null;
  }

  return (
    <>
      <ContainerStatistics dockerInfo={dockerInfo} engineState={engineState} />
      <SystemInformation dockerInfo={dockerInfo} />
      {dockerInfo.warnings && dockerInfo.warnings.length > 0 && (
        <WarningsSection warnings={dockerInfo.warnings} />
      )}
    </>
  );
};
