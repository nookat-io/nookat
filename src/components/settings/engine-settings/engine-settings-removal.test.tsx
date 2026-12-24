import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aContainer,
  CommandHandlers,
  recordCommands,
} from '../../../tests/containers';
import {
  CONFIG_COMMANDS,
  ORBSTACK_OPTION,
  usingDetectedEngine,
  usingNookatEngine,
} from '../../../tests/engine-options';
import {
  announceSetup,
  ENGINE_PROGRAMS_PLAN,
  engineSetup,
  later,
} from '../../../tests/engine-setup';
import { EngineOptions } from '../../../types/engine-options';
import { EngineRemoval } from '../../../types/engine-removal';
import { EngineSetup } from '../../../types/engine-setup';
import { EngineState } from '../../../types/engine-state';
import { EngineStatus } from '../../../types/engine-status';
import { ContainerState } from '../../containers/container-types';
import { EngineSettings } from './engine-settings';

const RUNNING: EngineStatus = { Running: 'Docker' };
const STOPPED: EngineStatus = {
  Unreachable: {
    kind: 'Endpoint',
    engine: 'Nookat Engine',
    endpoint: 'unix:///Users/me/.nookat/vm/nookat/docker.sock',
    failure: { kind: 'Refused' },
  },
};

const engine = vi.hoisted(() => ({
  status: 'Unknown' as EngineStatus,
  state: null as EngineState | null,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('../../../hooks/use-engine-status', () => ({
  useEngineStatus: () => ({
    status: engine.status,
    refetch: async () => {},
    isChecking: false,
    colimaManaged: true,
    operatingSystem: 'macos',
    timeline: null,
  }),
}));
vi.mock('../../../hooks/use-engine-state', () => ({
  useEngineState: () => ({ engineState: engine.state }),
}));

const CONTENTS = {
  containers: { web: aContainer('web', ContainerState.Running) },
  volumes: { pgdata: { name: 'pgdata' } },
  images: {
    nginx: { id: 'nginx', repository: 'nginx', tag: 'alpine' },
    api: { id: 'api', repository: 'api', tag: 'dev' },
  },
} as unknown as EngineState;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  engine.status = RUNNING;
  engine.state = CONTENTS;
});

afterEach(() => {
  engine.state = null;
});

async function renderSettings(
  options: EngineOptions | (() => EngineOptions),
  handlers: CommandHandlers = {}
) {
  const sent = recordCommands(
    {
      ...CONFIG_COMMANDS,
      get_engine_options: () =>
        typeof options === 'function' ? options() : options,
      get_binary_install_plan: () => ENGINE_PROGRAMS_PLAN,
      get_engine_setup: () => null,
      get_terminal_setup: () => null,
      get_engine_licenses: () => [],
      get_docker_info: () => null,
      is_colima_supported: () => true,
      check_colima_availability: () => true,
      get_connected_engine: () => ({
        name: 'Nookat Engine',
        endpoint: 'unix:///Users/me/.nookat/vm/nookat/docker.sock',
        is_managed_colima: true,
      }),
      get_colima_vm: () => Promise.reject('not needed here'),
      ...handlers,
    },
    { shouldMockEvents: true }
  );
  const view = render(<EngineSettings />);
  await screen.findByRole('heading', { name: 'Choose the engine' });
  return {
    user: userEvent.setup(),
    rerender: () => view.rerender(<EngineSettings />),
    count: (command: string) =>
      sent.filter(({ cmd }) => cmd === command).length,
  };
}

const RESET = 'Reset Nookat Engine';
const REMOVE = 'Remove Nookat Engine';
const button = (name: string) => screen.getByRole('button', { name });
const missing = (name: string) => screen.queryByRole('button', { name });

type User = ReturnType<typeof userEvent.setup>;

async function confirm(user: User, opener: string, action: string) {
  await user.click(button(opener));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByRole('textbox'), 'Nookat Engine');
  await user.click(within(dialog).getByRole('button', { name: action }));
  return dialog;
}

const listed = () =>
  within(screen.getByRole('list', { name: 'What is deleted' }))
    .getAllByRole('listitem')
    .map(item => item.textContent);

describe('removing Nookat Engine', () => {
  it('names everything in the engine and asks for its name before a removal', async () => {
    const { user, count } = await renderSettings(usingNookatEngine());

    await user.click(button(REMOVE));

    const dialog = screen.getByRole('dialog', {
      name: 'Remove Nookat Engine?',
    });
    expect(dialog).toHaveTextContent('Nookat then uses OrbStack.');
    expect(dialog).toHaveTextContent('This cannot be undone.');
    expect(listed()).toEqual([
      'Virtual machine1 container, 1 volume and 2 images',
      expect.stringContaining('Programs in ~/.nookat/engine'),
      'webContainer',
      'pgdataVolume',
      'nginx:alpineImage',
      'api:devImage',
    ]);
    expect(
      within(dialog).getByRole('button', { name: 'Remove' })
    ).toBeDisabled();
    expect(count('remove_nookat_engine')).toBe(0);
  });

  it('does not claim to know what a stopped engine holds', async () => {
    engine.status = STOPPED;
    const { user } = await renderSettings(usingNookatEngine());

    await user.click(button(RESET));

    expect(listed()).toEqual([
      expect.stringContaining('With every container, image and volume in it.'),
    ]);
  });

  it('does not list the containers of the engine in use as those of Nookat Engine', async () => {
    const { user } = await renderSettings(usingDetectedEngine('Stopped'));

    expect(missing(RESET)).not.toBeInTheDocument();
    await user.click(button(REMOVE));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Nookat keeps using OrbStack.'
    );
    expect(listed().join()).not.toContain('pgdata');
  });

  it.each([
    [false, undefined],
    [
      true,
      'Its programs stay in ~/.nookat/engine, because your Colima needs them.',
    ],
  ])(
    'removes the engine, says so and shows the engine in use after that (%#)',
    async (programsKept, description) => {
      let options = usingNookatEngine();
      const removal = later<EngineRemoval>();
      const { user } = await renderSettings(() => options, {
        remove_nookat_engine: () => removal.promise,
      });

      const dialog = await confirm(user, REMOVE, 'Remove');
      expect(
        within(dialog).getByRole('button', { name: 'Removing...' })
      ).toBeDisabled();

      options = usingDetectedEngine('NotSetUp');
      removal.answer({ programs_kept_for_colima: programsKept });

      await waitFor(() =>
        expect(screen.getByRole('radio', { name: 'OrbStack' })).toBeChecked()
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(missing(REMOVE)).not.toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith('Nookat Engine removed', {
        description,
      });
    }
  );

  it('shows why a removal failed and lets the user try again', async () => {
    const answers = [
      () => Promise.reject('~/.zprofile cannot be written'),
      () => ({ programs_kept_for_colima: false }),
    ];
    const { user, count } = await renderSettings(usingNookatEngine(), {
      remove_nookat_engine: () => answers.shift()!(),
    });

    await confirm(user, REMOVE, 'Remove');
    const reason = await screen.findByText('~/.zprofile cannot be written');
    expect(reason.closest('[data-tone]')).toHaveTextContent(
      'Could not remove Nookat Engine'
    );
    expect(toast.success).not.toHaveBeenCalled();

    await confirm(user, REMOVE, 'Remove');
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(count('remove_nookat_engine')).toBe(2);
    expect(
      screen.queryByText('~/.zprofile cannot be written')
    ).not.toBeInTheDocument();
  });
});

describe('resetting Nookat Engine', () => {
  it('deletes the engine first and then shows its new setup', async () => {
    const reset = later<EngineSetup>();
    const { user, rerender, count } = await renderSettings(
      usingNookatEngine(),
      { reset_nookat_engine: () => reset.promise }
    );

    const dialog = await confirm(user, RESET, 'Reset');
    expect(
      within(dialog).getByRole('button', { name: 'Resetting...' })
    ).toBeDisabled();

    engine.status = STOPPED;
    engine.state = null;
    rerender();
    expect(listed()).toContain('pgdataVolume');

    engine.status = { Unreachable: { kind: 'NoEngine' } };
    rerender();
    expect(
      screen.getByRole('list', { name: 'Setup steps', hidden: true })
    ).toBeInTheDocument();

    reset.answer(engineSetup({ step: 'DownloadImage' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    rerender();

    expect(
      await screen.findByRole('list', { name: 'Setup steps' })
    ).toBeInTheDocument();
    expect(missing(RESET)).not.toBeInTheDocument();
    expect(count('set_up_nookat_engine')).toBe(0);

    engine.status = RUNNING;
    await announceSetup({ status: 'Complete', step: 'StartVm' });
    rerender();
    expect(await screen.findByRole('button', { name: RESET })).toBeEnabled();
  });

  it('keeps the engine on the page when it could not be deleted', async () => {
    const { user } = await renderSettings(usingNookatEngine(), {
      reset_nookat_engine: () =>
        Promise.reject('The virtual machine did not stop'),
    });

    await confirm(user, RESET, 'Reset');

    const reason = await screen.findByText('The virtual machine did not stop');
    expect(reason.closest('[data-tone]')).toHaveTextContent(
      'Could not reset Nookat Engine'
    );
    expect(button(RESET)).toBeEnabled();
  });
});

describe('when Nookat Engine can be removed', () => {
  it('is not offered before the engine exists', async () => {
    await renderSettings(usingDetectedEngine('NotSetUp'));

    expect(missing(REMOVE)).not.toBeInTheDocument();
  });

  it('is offered when the state of the engine cannot be read', async () => {
    await renderSettings(usingNookatEngine(ORBSTACK_OPTION, null));

    expect(button(RESET)).toBeEnabled();
    expect(button(REMOVE)).toBeEnabled();
  });

  it('is offered after a setup that failed on the virtual machine and not while it runs', async () => {
    let options = usingDetectedEngine('NotSetUp');
    await renderSettings(() => options);

    await announceSetup({ step: 'StartVm' });
    options = usingDetectedEngine('Stopped');
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await screen.findByText('Not running');
    expect(missing(REMOVE)).not.toBeInTheDocument();

    await announceSetup({ step: 'StartVm', status: 'Failed', error: 'no' });
    expect(await screen.findByRole('button', { name: REMOVE })).toBeEnabled();
  });

  it('reads the state of the engine again after a setup that failed', async () => {
    let options = usingDetectedEngine('NotSetUp');
    await renderSettings(() => options);
    options = usingDetectedEngine('Stopped');

    await announceSetup({ step: 'StartVm', status: 'Failed', error: 'no' });

    expect(await screen.findByRole('button', { name: REMOVE })).toBeEnabled();
  });
});
