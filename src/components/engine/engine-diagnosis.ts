import { EngineChoice } from '../../types/config';
import {
  EndpointFailure,
  EngineStatus,
  EngineTimeline,
  EngineUnreachable,
  OperatingSystem,
} from '../../types/engine-status';
import { NOOKAT_ENGINE_NAME } from '../settings/engine-settings/engine-options';
import { ColimaProfileStatus } from '../settings/engine-settings/types';
import { formatMoment } from '../../utils/format';

const COLIMA_NAME = 'Colima';

export type EngineScreenKind =
  'checking' | 'running' | 'setup' | 'colima-stopped' | 'unreachable';

export type EngineTone = 'neutral' | 'ok' | 'warning' | 'error';

export interface EngineDiagnosis {
  kind: EngineScreenKind;
  label: string;
  tone: EngineTone;
  title: string;
  detail: string | null;
  endpoint: string | null;
  nextStep: string | null;
  engineToStart?: string;
}

interface DiagnosisContext {
  isChecking: boolean;
  colimaManaged: boolean | null;
  operatingSystem?: OperatingSystem | null;
}

const INSTALL_DOCKER: Record<OperatingSystem, string> = {
  macos: 'Install Docker Desktop or OrbStack, then retry.',
  windows: 'Install Docker Desktop, then retry.',
  linux: 'Install Docker Engine, then retry.',
};

const START_DOCKER: Record<OperatingSystem, string> = {
  macos: 'Start Docker Desktop or OrbStack, then retry.',
  windows: 'Start Docker Desktop, then retry.',
  linux:
    'Start the Docker service with sudo systemctl start docker, then retry.',
};

const GET_SOCKET_ACCESS: Record<OperatingSystem, string> = {
  macos: 'Give your user access to this socket, then retry.',
  windows:
    'Add your user to the docker-users group, then sign in again and retry.',
  linux:
    'Add your user to the docker group with sudo usermod -aG docker $USER, then log in again and retry.',
};

const ANSWER_TIMEOUT_SECONDS = 5;

export function diagnoseEngine(
  status: EngineStatus,
  { isChecking, colimaManaged, operatingSystem = null }: DiagnosisContext
): EngineDiagnosis {
  if (status === 'Unknown') {
    return isChecking ? checking() : checkFailed();
  }
  if ('Running' in status) {
    return {
      kind: 'running',
      label: 'Running',
      tone: 'ok',
      title: 'The engine is running',
      detail: null,
      endpoint: null,
      nextStep: null,
    };
  }
  return diagnoseUnreachable(
    status.Unreachable,
    colimaManaged === true,
    operatingSystem
  );
}

function checking(): EngineDiagnosis {
  return {
    kind: 'checking',
    label: 'Checking',
    tone: 'neutral',
    title: 'Looking for a container engine',
    detail: null,
    endpoint: null,
    nextStep: null,
  };
}

function checkFailed(): EngineDiagnosis {
  return {
    kind: 'unreachable',
    label: 'Unknown',
    tone: 'error',
    title: 'Nookat could not check the engine',
    detail: 'The engine check stopped before it found an answer.',
    endpoint: null,
    nextStep: 'Retry, and restart Nookat if it keeps failing.',
  };
}

function diagnoseUnreachable(
  reason: EngineUnreachable,
  colimaManaged: boolean,
  operatingSystem: OperatingSystem | null
): EngineDiagnosis {
  switch (reason.kind) {
    case 'NoDockerCli':
      return colimaManaged
        ? setup('No container engine is installed on this Mac yet.')
        : {
            kind: 'unreachable',
            label: 'Not installed',
            tone: 'warning',
            title: 'Docker is not installed',
            detail:
              'Nookat found neither the docker command nor a Docker engine on this computer.',
            endpoint: null,
            nextStep: operatingSystem
              ? INSTALL_DOCKER[operatingSystem]
              : 'Install Docker Engine or Docker Desktop, then retry.',
          };
    case 'NoEngine':
      return colimaManaged
        ? setup(
            'The docker command is installed, but no engine runs on this Mac.'
          )
        : {
            kind: 'unreachable',
            label: 'Not running',
            tone: 'warning',
            title: 'No Docker engine is running',
            detail:
              'The docker command is installed, but no Docker engine answers on this computer.',
            endpoint: null,
            nextStep: operatingSystem
              ? START_DOCKER[operatingSystem]
              : 'Start your Docker engine, then retry.',
          };
    case 'ColimaNotRunning':
      return reason.choice === EngineChoice.NookatEngine
        ? nookatEngineNotRunning(reason.vm)
        : colimaOfTheUserNotRunning(reason.profile, reason.vm);
    case 'Endpoint':
      return endpointFailure(
        reason.engine,
        reason.endpoint,
        reason.failure,
        operatingSystem
      );
    case 'UnchosenEndpoint': {
      const failure = endpointFailure(
        reason.engine,
        reason.endpoint,
        reason.failure,
        operatingSystem
      );
      return colimaManaged
        ? setup(
            `${failure.title}. Nookat connects to it by itself as soon as it answers.`,
            reason.endpoint
          )
        : failure;
    }
  }
}

function setup(
  detail: string,
  endpoint: string | null = null
): EngineDiagnosis {
  return {
    kind: 'setup',
    label: 'Not set up',
    tone: 'neutral',
    title: 'Set up Nookat Engine',
    detail,
    endpoint,
    nextStep: 'Install and start Nookat Engine to run containers.',
  };
}

export function managedEngineName(
  choice: EngineChoice,
  profile: string
): string {
  if (choice === EngineChoice.NookatEngine) {
    return NOOKAT_ENGINE_NAME;
  }
  return profile === 'default' ? COLIMA_NAME : `${COLIMA_NAME} (${profile})`;
}

function nookatEngineNotRunning(vm: ColimaProfileStatus): EngineDiagnosis {
  const stopped = {
    kind: 'colima-stopped' as const,
    label: 'Stopped',
    tone: 'warning' as const,
    endpoint: null,
    engineToStart: NOOKAT_ENGINE_NAME,
  };

  switch (vm) {
    case 'Missing':
      return {
        ...stopped,
        title: 'Nookat Engine has no virtual machine yet',
        detail:
          'The programs of Nookat Engine are installed, but its virtual machine does not exist.',
        nextStep: 'Start Nookat Engine to create its virtual machine.',
      };
    case 'Broken':
      return {
        ...stopped,
        tone: 'error',
        label: 'Broken',
        title: 'Nookat Engine is broken',
        detail: 'Nookat Engine reports its virtual machine as broken.',
        nextStep:
          'Start Nookat Engine again. If it keeps failing, the logs of the start show the reason.',
      };
    default:
      return {
        ...stopped,
        title: 'Nookat Engine is stopped',
        detail:
          'Nookat Engine runs your containers in a small Linux virtual machine, and that virtual machine is not running.',
        nextStep: 'Start Nookat Engine to see your containers.',
      };
  }
}

function colimaOfTheUserNotRunning(
  profile: string,
  vm: ColimaProfileStatus
): EngineDiagnosis {
  const name = managedEngineName(EngineChoice.DetectedEngine, profile);
  const stopped = {
    kind: 'colima-stopped' as const,
    label: 'Stopped',
    tone: 'warning' as const,
    endpoint: null,
    engineToStart: COLIMA_NAME,
  };

  switch (vm) {
    case 'Missing':
      return {
        ...stopped,
        title: `${name} has no VM yet`,
        detail: `Colima is installed, but the ${profile} profile has never been started.`,
        nextStep: 'Start Colima to create its VM.',
      };
    case 'Broken':
      return {
        ...stopped,
        tone: 'error',
        label: 'Broken',
        title: `${name} is broken`,
        detail: `Colima reports the VM of the ${profile} profile as broken.`,
        nextStep:
          'Start Colima again, and run colima status in a terminal if it keeps failing.',
      };
    default:
      return {
        ...stopped,
        title: `${name} is stopped`,
        detail:
          'Colima runs your containers in a Linux VM, and that VM is not running.',
        nextStep: 'Start Colima to see your containers.',
      };
  }
}

function endpointFailure(
  engine: string,
  endpoint: string,
  failure: EndpointFailure,
  operatingSystem: OperatingSystem | null
): EngineDiagnosis {
  const unreachable = { kind: 'unreachable' as const, endpoint };

  switch (failure.kind) {
    case 'NothingThere':
      return {
        ...unreachable,
        label: 'Not running',
        tone: 'warning',
        title: `${engine} is not running`,
        detail: 'Nothing is listening at this address.',
        nextStep: `Start ${engine}, then retry.`,
      };
    case 'Refused':
      return {
        ...unreachable,
        label: 'Not running',
        tone: 'warning',
        title: `${engine} is not running`,
        detail:
          'Nothing accepts connections at this address, so the engine has probably stopped.',
        nextStep: `Start ${engine}, then retry.`,
      };
    case 'PermissionDenied':
      return {
        ...unreachable,
        label: 'No access',
        tone: 'error',
        title: `Nookat has no access to ${engine}`,
        detail: 'The system denied Nookat access to this address.',
        nextStep: operatingSystem
          ? GET_SOCKET_ACCESS[operatingSystem]
          : 'Give your user access to this socket, then retry.',
      };
    case 'NoAnswer':
      return {
        ...unreachable,
        label: 'Not answering',
        tone: 'error',
        title: `${engine} does not answer`,
        detail: `The engine at this address did not answer within ${ANSWER_TIMEOUT_SECONDS} seconds.`,
        nextStep: `Wait until ${engine} finishes starting, or restart it, then retry.`,
      };
    case 'Failed':
      return {
        ...unreachable,
        label: 'Unreachable',
        tone: 'error',
        title: `Nookat could not talk to ${engine}`,
        detail: `The connection to this address failed: ${failure.error}`,
        nextStep: `Restart ${engine}, then retry.`,
      };
  }
}

export function describeTimeline(
  diagnosis: EngineDiagnosis,
  timeline: EngineTimeline | null,
  now: Date,
  locale?: string
): string | null {
  const showsTimeline =
    diagnosis.kind !== 'checking' && diagnosis.kind !== 'setup';
  if (!timeline || !showsTimeline) {
    return null;
  }

  const moment = (iso: string) => formatMoment(new Date(iso), now, locale);
  const since = `${diagnosis.label} since ${moment(timeline.status_since)}`;
  if (diagnosis.kind === 'running') {
    return since;
  }

  const lastReached = timeline.last_reachable_at
    ? `last reached ${moment(timeline.last_reachable_at)}`
    : 'not reached since Nookat started';
  return `${since}, ${lastReached}`;
}
