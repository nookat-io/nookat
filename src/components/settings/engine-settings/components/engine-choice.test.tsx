import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandHandlers, recordCommands } from '../../../../tests/containers';
import {
  COLIMA_OPTION,
  CONFIG_COMMANDS,
  ORBSTACK_OPTION,
  usingDetectedEngine,
  usingNookatEngine,
} from '../../../../tests/engine-options';
import { ENGINE_PROGRAMS_PLAN, later } from '../../../../tests/engine-setup';
import { EngineOptions } from '../../../../types/engine-options';
import { useEngineOptions } from '../hooks';
import { EngineChoiceSection } from './engine-choice';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const setUp = vi.fn();
const switched = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function Section({ isEngineBusy = false, isSetupVisible = false }) {
  return (
    <EngineChoiceSection
      control={useEngineOptions(null)}
      isEngineBusy={isEngineBusy}
      isSetupVisible={isSetupVisible}
      onSetUpNookatEngine={setUp}
      onSwitchedToDetectedEngine={switched}
    />
  );
}

function renderChoice(
  options: EngineOptions,
  handlers: CommandHandlers = {},
  props: { isEngineBusy?: boolean; isSetupVisible?: boolean } = {}
) {
  const sent = recordCommands({
    ...CONFIG_COMMANDS,
    get_engine_options: () => options,
    get_binary_install_plan: () => ENGINE_PROGRAMS_PLAN,
    update_engine_choice: () => null,
    ...handlers,
  });
  render(<Section {...props} />);
  return {
    user: userEvent.setup(),
    changes: () =>
      sent.filter(({ cmd }) =>
        /^(update_engine_choice|stop_|set_up)/.test(cmd)
      ),
    reads: () => sent.filter(({ cmd }) => cmd === 'get_engine_options').length,
  };
}

const option = (name: string) => screen.findByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });

const TO_NOOKAT_ENGINE = [
  'Images, containers and volumes stay in OrbStack. Nookat does not copy them, and you do not see them here while Nookat uses Nookat Engine.',
  'Nookat does not stop or change OrbStack. You can switch back to it here at any time.',
];
const STARTS_FIRST =
  'Nookat starts Nookat Engine first and stays on OrbStack until it runs.';
const toDetectedEngine = (name: string) => [
  `Images, containers and volumes stay in Nookat Engine. Nookat does not copy them, and you do not see them here while Nookat uses ${name}.`,
  'Nookat does not stop or remove Nookat Engine. You can switch back to it here at any time.',
];
const TO_ORBSTACK = toDetectedEngine('OrbStack');
const DOES_NOT_ANSWER =
  'OrbStack does not answer now. Nookat connects to it as soon as it does.';

describe('EngineChoiceSection', () => {
  it('shows a spinner, then why the engines could not be checked, and tries again', async () => {
    const first = later<EngineOptions>();
    const answers = [() => first.promise, () => usingDetectedEngine()];
    const { user } = renderChoice(usingDetectedEngine(), {
      get_engine_options: () => answers.shift()!(),
    });
    const spinner = 'Checking the engines on this Mac...';
    expect(screen.getByText(spinner)).toBeInTheDocument();

    first.refuse('no home directory');
    const reason = await screen.findByText('no home directory');
    expect(reason.closest('[data-tone]')).toHaveTextContent(
      'Could not check the engines on this Mac'
    );
    expect(screen.queryByText(spinner)).not.toBeInTheDocument();
    await user.click(button('Retry'));

    expect(await option('OrbStack')).toBeChecked();
    expect(screen.queryByText('no home directory')).not.toBeInTheDocument();
  });

  const NOOKAT_DESCRIPTION =
    'Docker in a small Linux virtual machine that only Nookat manages.';
  const FOUND = `Found on this Mac at ${ORBSTACK_OPTION.endpoint}`;
  const orbStack = (state: 'Running' | 'Stopped' | 'NotAnswering') =>
    usingNookatEngine({ ...ORBSTACK_OPTION, state });

  it.each([
    [usingDetectedEngine('Running'), `${NOOKAT_DESCRIPTION} Running`, FOUND],
    [
      usingDetectedEngine('Stopped'),
      `${NOOKAT_DESCRIPTION} Not running`,
      FOUND,
    ],
    [
      usingDetectedEngine('NotSetUp'),
      `${NOOKAT_DESCRIPTION} Not set up`,
      FOUND,
    ],
    [usingDetectedEngine(null), NOOKAT_DESCRIPTION, FOUND],
    [orbStack('Running'), NOOKAT_DESCRIPTION, `${FOUND} Running`],
    [orbStack('Stopped'), NOOKAT_DESCRIPTION, `${FOUND} Not running`],
    [orbStack('NotAnswering'), NOOKAT_DESCRIPTION, `${FOUND} Not answering`],
  ])(
    'selects the engine in use and shows the state of the other one (%#)',
    async (options, nookatEngine, detectedEngine) => {
      renderChoice(options);

      const nookat = await option('Nookat Engine');
      const detected = await option('OrbStack');

      expect(nookat).toHaveAccessibleDescription(nookatEngine);
      expect(detected).toHaveAccessibleDescription(detectedEngine);
      const inUse = options.choice === 'nookat_engine' ? nookat : detected;
      expect(screen.getByRole('radio', { checked: true })).toBe(inUse);
    }
  );

  it('says how another engine gets here when Nookat found none', async () => {
    renderChoice(usingNookatEngine(null));

    const another = await option('Another engine');

    expect(another).toBeDisabled();
    expect(another).toHaveAccessibleDescription(
      'Nookat found no other engine on this Mac. Start Docker Desktop, OrbStack or Colima, and it appears here.'
    );
  });

  it.each<[EngineOptions, string[]]>([
    [
      usingDetectedEngine('NotSetUp'),
      [
        ...TO_NOOKAT_ENGINE,
        'Nookat Engine is not set up yet, so its setup starts now. Nookat stays on OrbStack until it is finished.',
        'What will be installed: Colima 0.10.3, Lima 2.2.1, Docker CLI 29.10.0, Docker Compose 5.8.1 and Docker Buildx 0.39.1 into /Users/me/.nookat/engine, and a Linux virtual machine that only Nookat uses. Downloads up to 162 MB of programs and a virtual machine image of about 330 MB.',
      ],
    ],
    [usingDetectedEngine('Stopped'), [...TO_NOOKAT_ENGINE, STARTS_FIRST]],
    [usingDetectedEngine(null), [...TO_NOOKAT_ENGINE, STARTS_FIRST]],
    [usingDetectedEngine('Running'), TO_NOOKAT_ENGINE],
    [orbStack('Running'), TO_ORBSTACK],
    [orbStack('Stopped'), [...TO_ORBSTACK, DOES_NOT_ANSWER]],
    [orbStack('NotAnswering'), [...TO_ORBSTACK, DOES_NOT_ANSWER]],
    [
      usingNookatEngine({ ...COLIMA_OPTION, state: 'Stopped' }),
      [
        ...toDetectedEngine('Colima'),
        'Colima is stopped. You can start it on this page after the switch.',
      ],
    ],
  ])(
    'explains a switch and makes it once, but not after Cancel (%#)',
    async (options, texts) => {
      const name =
        options.choice === 'nookat_engine'
          ? options.detected_engine!.name
          : 'Nookat Engine';
      const confirm =
        options.nookat_engine.state === 'NotSetUp'
          ? 'Set up and switch'
          : 'Switch';
      const { user, changes, reads } = renderChoice(options);
      await user.click(await option(name));
      const dialog = screen.getByRole('dialog', { name: `Switch to ${name}?` });
      await waitFor(() =>
        expect(
          [...dialog.querySelectorAll('p')].map(text => text.textContent)
        ).toEqual(texts)
      );
      await user.click(button('Cancel'));
      expect(await option(name)).not.toBeChecked();
      expect([...changes(), ...setUp.mock.calls]).toEqual([]);

      await user.click(await option(name));
      await user.click(button(confirm));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      if (name === 'Nookat Engine') {
        expect(setUp).toHaveBeenCalledTimes(1);
        expect(changes()).toEqual([]);
        expect(await option('OrbStack')).toBeChecked();
        return;
      }
      await waitFor(() => expect(switched).toHaveBeenCalledTimes(1));
      expect(changes()).toEqual([
        { cmd: 'update_engine_choice', args: { choice: 'detected_engine' } },
      ]);
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        `Switched to ${name}`
      );
      expect(reads()).toBe(2);
      expect(setUp).not.toHaveBeenCalled();
    }
  );

  type User = ReturnType<typeof userEvent.setup>;

  it.each([
    ['Cancel', (user: User) => user.click(button('Cancel'))],
    ['Escape', (user: User) => user.keyboard('{Escape}')],
  ])(
    'returns the focus to the engine in use after %s',
    async (_, closeDialog) => {
      const { user } = renderChoice(usingDetectedEngine());
      const inUse = await option('OrbStack');
      await user.click(await option('Nookat Engine'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      await closeDialog(user);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(inUse).toHaveFocus());
      expect(inUse).toBeChecked();
    }
  );

  it('opens the dialog only after a click when the detected engine went away and came back', async () => {
    const answers = { current: usingNookatEngine() };
    const { user } = renderChoice(answers.current, {
      get_engine_options: () => answers.current,
    });
    const returnToTheWindow = (options: EngineOptions) => {
      answers.current = options;
      return act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
    };
    await user.click(await option('OrbStack'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await returnToTheWindow(usingNookatEngine(null));
    expect(await option('Another engine')).toBeDisabled();
    await returnToTheWindow(usingNookatEngine());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(await option('OrbStack'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps Nookat Engine selected and says why the switch failed', async () => {
    const stored = later<null>();
    const { user } = renderChoice(usingNookatEngine(), {
      update_engine_choice: () => stored.promise,
    });
    await user.click(await option('OrbStack'));
    await user.click(button('Switch'));
    expect(await option('OrbStack')).toBeDisabled();

    stored.refuse('disk is full');

    expect(await screen.findByText('disk is full')).toBeInTheDocument();
    expect(screen.getByText('Could not switch the engine')).toBeInTheDocument();
    expect(await option('Nookat Engine')).toBeChecked();
    expect(await option('OrbStack')).toBeEnabled();
    expect(switched).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  const STOPPABLE =
    'Stopping it also stops its containers and deletes nothing.';

  it.each([
    [
      'Nookat Engine',
      usingDetectedEngine('Running'),
      `It takes memory while Nookat uses OrbStack. ${STOPPABLE}`,
      'nookat_engine',
    ],
    [
      'Colima',
      usingNookatEngine(COLIMA_OPTION),
      `It takes memory while Nookat uses Nookat Engine. ${STOPPABLE}`,
      'detected_engine',
    ],
  ])(
    'offers to stop %s, which still runs, also after a failed stop',
    async (name, options, text, engine) => {
      const answer = later<null>();
      const answers = [() => Promise.reject('timeout'), () => answer.promise];
      const { user, changes, reads } = renderChoice(options, {
        stop_unused_engine: () => answers.shift()!(),
      });
      const title = await screen.findByText(`${name} is running too`);
      expect(title.closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
      expect(screen.getByText(text)).toBeInTheDocument();

      await user.click(button(`Stop ${name}`));
      expect(await screen.findByText('timeout')).toBeInTheDocument();
      expect(screen.getByText(`Could not stop ${name}`)).toBeInTheDocument();
      await user.dblClick(button(`Stop ${name}`));

      expect(screen.queryByText('timeout')).not.toBeInTheDocument();
      expect(button('Stopping...')).toBeDisabled();
      expect(await option(name)).toBeDisabled();
      const stop = { cmd: 'stop_unused_engine', args: { engine } };
      expect(changes()).toEqual([stop, stop]);
      answer.answer(null);
      await waitFor(() => expect(reads()).toBe(2));
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(`${name} stopped`);
    }
  );

  it('asks the user to quit a running engine that Nookat cannot stop', async () => {
    renderChoice(usingNookatEngine());

    const title = await screen.findByText('OrbStack is running too');
    const note = title.closest<HTMLElement>('[data-tone]')!;

    expect(note).toHaveTextContent(
      'It takes memory while Nookat uses Nookat Engine. Nookat cannot stop it, so quit it yourself if you do not need it.'
    );
    expect(within(note).queryByRole('button')).not.toBeInTheDocument();
  });

  const at = (endpoint: string) =>
    usingNookatEngine({ ...ORBSTACK_OPTION, endpoint });

  it.each([
    ['at a tcp endpoint', at('tcp://10.0.0.5:2376'), false],
    ['at an ssh endpoint', at('ssh://me@build-server'), false],
    ['that is stopped', orbStack('Stopped'), false],
    ['next to a visible setup', usingDetectedEngine('Running'), true],
  ])('shows no note about an engine %s', async (_, options, isSetupVisible) => {
    renderChoice(options, {}, { isSetupVisible });

    await option('OrbStack');

    expect(screen.queryByText(/is running too/)).not.toBeInTheDocument();
  });

  it('lets a long endpoint wrap inside its option', async () => {
    const endpoint = `unix:///Users/me/${'long-folder/'.repeat(12)}docker.sock`;
    renderChoice(at(endpoint));

    const address = await screen.findByText(endpoint);

    expect(address).toHaveClass('wrap-anywhere');
    expect(address.closest('div')).toHaveClass('min-w-0');
  });
});
