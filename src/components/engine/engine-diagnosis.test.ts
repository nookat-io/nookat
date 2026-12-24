import { describe, expect, it } from 'vitest';
import { EngineChoice } from '../../types/config';
import {
  EndpointFailure,
  EngineStatus,
  EngineUnreachable,
} from '../../types/engine-status';
import { describeTimeline, diagnoseEngine } from './engine-diagnosis';

const onMac = {
  isChecking: false,
  colimaManaged: true,
  operatingSystem: 'macos' as const,
};
const onLinux = {
  isChecking: false,
  colimaManaged: false,
  operatingSystem: 'linux' as const,
};
const onWindows = {
  isChecking: false,
  colimaManaged: false,
  operatingSystem: 'windows' as const,
};

const unreachable = (reason: EngineUnreachable): EngineStatus => ({
  Unreachable: reason,
});

const dockerDesktop = (failure: EndpointFailure): EngineStatus =>
  unreachable({
    kind: 'Endpoint',
    engine: 'Docker Desktop',
    endpoint: 'unix:///Users/me/.docker/run/docker.sock',
    failure,
  });

describe('diagnoseEngine', () => {
  it('lets the page load while the first check runs', () => {
    expect(
      diagnoseEngine('Unknown', { isChecking: true, colimaManaged: null })
    ).toMatchObject({ kind: 'checking', label: 'Checking' });
  });

  it('asks for a retry when the check itself failed', () => {
    expect(diagnoseEngine('Unknown', onMac)).toMatchObject({
      kind: 'unreachable',
      label: 'Unknown',
      title: 'Nookat could not check the engine',
    });
  });

  it('reports a running engine', () => {
    expect(diagnoseEngine({ Running: 'Docker' }, onMac)).toMatchObject({
      kind: 'running',
      tone: 'ok',
    });
  });

  it.each<EngineUnreachable>([{ kind: 'NoDockerCli' }, { kind: 'NoEngine' }])(
    'offers to set up Nookat Engine on a Mac without an engine ($kind), without calling it an error',
    reason => {
      const diagnosis = diagnoseEngine(unreachable(reason), onMac);

      expect(diagnosis).toMatchObject({
        kind: 'setup',
        tone: 'neutral',
        label: 'Not set up',
        title: 'Set up Nookat Engine',
        endpoint: null,
        nextStep: 'Install and start Nookat Engine to run containers.',
      });
      expect(JSON.stringify(diagnosis)).not.toMatch(/error/i);
    }
  );

  it.each<[EndpointFailure, string]>([
    [{ kind: 'NothingThere' }, 'Docker Desktop is not running'],
    [{ kind: 'NoAnswer' }, 'Docker Desktop does not answer'],
    [{ kind: 'PermissionDenied' }, 'Nookat has no access to Docker Desktop'],
  ])(
    'offers the setup next to an engine nobody chose that fails with %o',
    (failure, problem) => {
      expect(
        diagnoseEngine(
          unreachable({
            kind: 'UnchosenEndpoint',
            engine: 'Docker Desktop',
            endpoint: 'unix:///Users/me/.docker/run/docker.sock',
            failure,
          }),
          onMac
        )
      ).toMatchObject({
        kind: 'setup',
        tone: 'neutral',
        title: 'Set up Nookat Engine',
        detail: `${problem}. Nookat connects to it by itself as soon as it answers.`,
        endpoint: 'unix:///Users/me/.docker/run/docker.sock',
      });
    }
  );

  it.each([
    [onLinux, 'Install Docker Engine, then retry.'],
    [onWindows, 'Install Docker Desktop, then retry.'],
  ])(
    'tells %o users which Docker to install when the CLI is missing',
    (platform, nextStep) => {
      expect(
        diagnoseEngine(unreachable({ kind: 'NoDockerCli' }), platform)
      ).toMatchObject({
        kind: 'unreachable',
        label: 'Not installed',
        title: 'Docker is not installed',
        nextStep,
      });
    }
  );

  it.each([
    [
      onLinux,
      'Start the Docker service with sudo systemctl start docker, then retry.',
    ],
    [onWindows, 'Start Docker Desktop, then retry.'],
  ])(
    'tells %o users how to start Docker when only the CLI is there',
    (platform, nextStep) => {
      expect(
        diagnoseEngine(unreachable({ kind: 'NoEngine' }), platform)
      ).toMatchObject({
        kind: 'unreachable',
        label: 'Not running',
        title: 'No Docker engine is running',
        nextStep,
      });
    }
  );

  it('keeps a next step that fits every platform until the platform is known', () => {
    expect(
      diagnoseEngine(unreachable({ kind: 'NoDockerCli' }), {
        isChecking: false,
        colimaManaged: false,
      }).nextStep
    ).toBe('Install Docker Engine or Docker Desktop, then retry.');
  });

  it.each([
    [
      onLinux,
      'Add your user to the docker group with sudo usermod -aG docker $USER, then log in again and retry.',
    ],
    [
      onWindows,
      'Add your user to the docker-users group, then sign in again and retry.',
    ],
    [onMac, 'Give your user access to this socket, then retry.'],
  ])(
    'tells %o users how to get access to a socket they may not open',
    (platform, nextStep) => {
      expect(
        diagnoseEngine(dockerDesktop({ kind: 'PermissionDenied' }), platform)
          .nextStep
      ).toBe(nextStep);
    }
  );

  const STOPPED = { label: 'Stopped', tone: 'warning' };
  const BROKEN = { label: 'Broken', tone: 'error' };
  const COLIMA_IS_STOPPED = {
    ...STOPPED,
    title: 'Colima is stopped',
    detail:
      'Colima runs your containers in a Linux VM, and that VM is not running.',
    nextStep: 'Start Colima to see your containers.',
  };
  const NOOKAT_ENGINE_IS_STOPPED = {
    ...STOPPED,
    title: 'Nookat Engine is stopped',
    detail:
      'Nookat Engine runs your containers in a small Linux virtual machine, and that virtual machine is not running.',
    nextStep: 'Start Nookat Engine to see your containers.',
  };

  it.each([
    ['Stopped', COLIMA_IS_STOPPED],
    ['Unknown', COLIMA_IS_STOPPED],
    [
      'Missing',
      {
        ...STOPPED,
        title: 'Colima has no VM yet',
        detail:
          'Colima is installed, but the default profile has never been started.',
        nextStep: 'Start Colima to create its VM.',
      },
    ],
    [
      'Broken',
      {
        ...BROKEN,
        title: 'Colima is broken',
        detail: 'Colima reports the VM of the default profile as broken.',
        nextStep:
          'Start Colima again, and run colima status in a terminal if it keeps failing.',
      },
    ],
  ] as const)(
    'offers to start the Colima of the user when its VM is %s',
    (vm, expected) => {
      expect(
        diagnoseEngine(
          unreachable({
            kind: 'ColimaNotRunning',
            choice: EngineChoice.DetectedEngine,
            profile: 'default',
            vm,
          }),
          onMac
        )
      ).toEqual({
        kind: 'colima-stopped',
        endpoint: null,
        engineToStart: 'Colima',
        ...expected,
      });
    }
  );

  it.each([
    ['Stopped', NOOKAT_ENGINE_IS_STOPPED],
    ['Unknown', NOOKAT_ENGINE_IS_STOPPED],
    [
      'Missing',
      {
        ...STOPPED,
        title: 'Nookat Engine has no virtual machine yet',
        detail:
          'The programs of Nookat Engine are installed, but its virtual machine does not exist.',
        nextStep: 'Start Nookat Engine to create its virtual machine.',
      },
    ],
    [
      'Broken',
      {
        ...BROKEN,
        title: 'Nookat Engine is broken',
        detail: 'Nookat Engine reports its virtual machine as broken.',
        nextStep:
          'Start Nookat Engine again. If it keeps failing, the logs of the start show the reason.',
      },
    ],
  ] as const)(
    'offers to start Nookat Engine when its virtual machine is %s',
    (vm, expected) => {
      expect(
        diagnoseEngine(
          unreachable({
            kind: 'ColimaNotRunning',
            choice: EngineChoice.NookatEngine,
            profile: 'nookat',
            vm,
          }),
          onMac
        )
      ).toEqual({
        kind: 'colima-stopped',
        endpoint: null,
        engineToStart: 'Nookat Engine',
        ...expected,
      });
    }
  );

  it.each(['work', 'nookat'])(
    'names the Colima profile %s of the user',
    profile => {
      expect(
        diagnoseEngine(
          unreachable({
            kind: 'ColimaNotRunning',
            choice: EngineChoice.DetectedEngine,
            profile,
            vm: 'Broken',
          }),
          onMac
        )
      ).toMatchObject({
        ...BROKEN,
        title: `Colima (${profile}) is broken`,
        engineToStart: 'Colima',
      });
    }
  );

  it.each([
    [
      { kind: 'NothingThere' },
      'Not running',
      'Docker Desktop is not running',
      'Start Docker Desktop, then retry.',
    ],
    [
      { kind: 'Refused' },
      'Not running',
      'Docker Desktop is not running',
      'Start Docker Desktop, then retry.',
    ],
    [
      { kind: 'PermissionDenied' },
      'No access',
      'Nookat has no access to Docker Desktop',
      'Give your user access to this socket, then retry.',
    ],
    [
      { kind: 'NoAnswer' },
      'Not answering',
      'Docker Desktop does not answer',
      'Wait until Docker Desktop finishes starting, or restart it, then retry.',
    ],
  ] as const)(
    'explains an engine that fails with %o and gives one next step',
    (failure, label, title, nextStep) => {
      const diagnosis = diagnoseEngine(dockerDesktop(failure), onMac);

      expect(diagnosis).toMatchObject({
        kind: 'unreachable',
        label,
        title,
        nextStep,
      });
      expect(diagnosis.endpoint).toBe(
        'unix:///Users/me/.docker/run/docker.sock'
      );
    }
  );

  it('shows the error an engine answered with', () => {
    expect(
      diagnoseEngine(
        dockerDesktop({ kind: 'Failed', error: 'the daemon is starting' }),
        onMac
      ).detail
    ).toBe('The connection to this address failed: the daemon is starting');
  });
});

describe('describeTimeline', () => {
  const now = new Date(2026, 11, 7, 12, 0);
  const at = (hour: number, minute: number) =>
    new Date(2026, 11, 7, hour, minute).toISOString();
  const stopped = diagnoseEngine(
    unreachable({
      kind: 'ColimaNotRunning',
      choice: EngineChoice.DetectedEngine,
      profile: 'default',
      vm: 'Stopped',
    }),
    onMac
  );

  it('says since when the status holds and when the engine last answered', () => {
    expect(
      describeTimeline(
        stopped,
        { status_since: at(10, 42), last_reachable_at: at(10, 40) },
        now,
        'en-GB'
      )
    ).toBe('Stopped since 10:42, last reached 10:40');
  });

  it('says when Nookat has not reached the engine since it started', () => {
    expect(
      describeTimeline(
        stopped,
        { status_since: at(9, 5), last_reachable_at: null },
        now,
        'en-GB'
      )
    ).toBe('Stopped since 09:05, not reached since Nookat started');
  });

  it('says only since when a running engine runs', () => {
    expect(
      describeTimeline(
        diagnoseEngine({ Running: 'Docker' }, onMac),
        { status_since: at(8, 0), last_reachable_at: at(11, 59) },
        now,
        'en-GB'
      )
    ).toBe('Running since 08:00');
  });

  it('leaves the first-run setup and the first check without a timeline', () => {
    const timeline = { status_since: at(8, 0), last_reachable_at: null };

    expect(
      describeTimeline(
        diagnoseEngine(unreachable({ kind: 'NoDockerCli' }), onMac),
        timeline,
        now
      )
    ).toBeNull();
    expect(
      describeTimeline(
        diagnoseEngine('Unknown', { isChecking: true, colimaManaged: true }),
        timeline,
        now
      )
    ).toBeNull();
  });

  it('has no timeline before the first snapshot', () => {
    expect(describeTimeline(stopped, null, now)).toBeNull();
  });
});
