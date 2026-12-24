import { ColimaProfileStatus } from '../components/settings/engine-settings/types';
import { EngineChoice } from './config';
import { IsoDateString } from './iso-date-string';

export type EngineInfo = 'Docker';

export type EndpointFailure =
  | { kind: 'NothingThere' }
  | { kind: 'Refused' }
  | { kind: 'PermissionDenied' }
  | { kind: 'NoAnswer' }
  | { kind: 'Failed'; error: string };

export type EngineUnreachable =
  | { kind: 'NoDockerCli' }
  | { kind: 'NoEngine' }
  | {
      kind: 'ColimaNotRunning';
      choice: EngineChoice;
      profile: string;
      vm: ColimaProfileStatus;
    }
  | {
      kind: 'Endpoint' | 'UnchosenEndpoint';
      engine: string;
      endpoint: string;
      failure: EndpointFailure;
    };

export type EngineStatus =
  'Unknown' | { Running: EngineInfo } | { Unreachable: EngineUnreachable };

export type OperatingSystem = 'macos' | 'windows' | 'linux';

export interface EngineTimeline {
  status_since: IsoDateString;
  last_reachable_at: IsoDateString | null;
}

export type EngineContextValue = {
  status: EngineStatus;
  refetch: () => Promise<void>;
  isChecking: boolean;
  colimaManaged: boolean | null;
  operatingSystem: OperatingSystem | null;
  timeline: EngineTimeline | null;
};
