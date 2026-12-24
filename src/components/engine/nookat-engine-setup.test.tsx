import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { recordCommands } from '../../tests/containers';
import {
  announceSetup,
  ENGINE_PROGRAMS_PLAN,
  engineSetup,
  later,
} from '../../tests/engine-setup';
import { EngineSetup, EngineSetupStep } from '../../types/engine-setup';
import { NookatEngineSetup } from './nookat-engine-setup';
import { useEngineSetup } from './use-engine-setup';

const STEPS: { id: EngineSetupStep; title: string }[] = [
  { id: 'DownloadPrograms', title: 'Download the programs' },
  { id: 'InstallPrograms', title: 'Install the programs' },
  { id: 'DownloadImage', title: 'Download the virtual machine image' },
  { id: 'StartVm', title: 'Start the virtual machine' },
];

const NOTE_WITHOUT_THE_PLAN =
  'Colima, Lima, the Docker CLI, Docker Compose and Docker Buildx, and a Linux virtual machine that only Nookat uses. Downloads the programs and a virtual machine image of about 330 MB.';

function SetupSection() {
  return <NookatEngineSetup {...useEngineSetup(() => {})} />;
}

async function renderSetup({
  current = null,
  plan = () => ENGINE_PROGRAMS_PLAN,
  start = () => engineSetup(),
}: {
  current?: EngineSetup | null;
  plan?: () => unknown;
  start?: () => unknown;
} = {}) {
  const sent = recordCommands(
    {
      get_engine_setup: () => current,
      get_binary_install_plan: plan,
      set_up_nookat_engine: start,
    },
    { shouldMockEvents: true }
  );
  render(<SetupSection />);
  await waitFor(() =>
    expect(sent.map(({ cmd }) => cmd)).toContain('get_engine_setup')
  );
  return {
    setupCalls: () =>
      sent.filter(({ cmd }) => cmd === 'set_up_nookat_engine').length,
  };
}

const stepItems = () =>
  within(screen.getByRole('list', { name: 'Setup steps' })).getAllByRole(
    'listitem'
  );

const states = () =>
  stepItems().map(
    item =>
      within(item).getByText(/^(Waiting|In progress|Done|Failed)$/).textContent
  );

describe('NookatEngineSetup', () => {
  it('says what it installs before the first click', async () => {
    await renderSetup();

    expect(
      await screen.findByText(
        'Colima 0.10.3, Lima 2.2.1, Docker CLI 29.10.0, Docker Compose 5.8.1 and Docker Buildx 0.39.1 into /Users/me/.nookat/engine, and a Linux virtual machine that only Nookat uses. Downloads up to 162 MB of programs and a virtual machine image of about 330 MB.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('What will be installed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    ).toBeEnabled();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it.each([
    ['loads', () => new Promise(() => {})],
    ['fails', () => Promise.reject('uname: exit status 1')],
  ])('can start while the plan %s', async (_, plan) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { setupCalls } = await renderSetup({ plan });

    expect(screen.getByText(NOTE_WITHOUT_THE_PLAN)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    );

    expect(setupCalls()).toBe(1);
    expect(states()).toEqual(['In progress', 'Waiting', 'Waiting', 'Waiting']);
  });

  it('starts one setup however often the button is clicked', async () => {
    const user = userEvent.setup();
    const answer = later<EngineSetup>();
    const { setupCalls } = await renderSetup({ start: () => answer.promise });

    await user.dblClick(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    );

    expect(setupCalls()).toBe(1);
    expect(
      screen.getByRole('button', { name: 'Setting up...' })
    ).toBeDisabled();
    expect(
      screen.queryByText('What will be installed')
    ).not.toBeInTheDocument();
    expect(states()).toEqual(['Waiting', 'Waiting', 'Waiting', 'Waiting']);
  });

  it('shows the download of the programs with a percentage', async () => {
    await renderSetup({
      current: engineSetup({
        download: {
          component: 'Lima 2.2.1',
          received_bytes: 21_400_000,
          total_bytes: 161_234_729,
        },
      }),
    });

    expect(
      await screen.findByText('Lima 2.2.1, 21.4 of 161.2 MB')
    ).toBeInTheDocument();
    expect(screen.getByText('13%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Download the programs' })
    ).toHaveAttribute('aria-valuenow', '13');
  });

  it.each([
    [
      1,
      'Unpacking the programs and checking that they run on this Mac',
      ['Done', 'In progress', 'Waiting', 'Waiting'],
    ],
    [
      2,
      'About 330 MB. This step cannot show a percentage and can take several minutes.',
      ['Done', 'Done', 'In progress', 'Waiting'],
    ],
    [
      3,
      'Starting the virtual machine and waiting for Docker to answer',
      ['Done', 'Done', 'Done', 'In progress'],
    ],
  ])(
    'shows step index %i without a percentage while it runs',
    async (index, text, expectedStates) => {
      await renderSetup({ current: engineSetup({ step: STEPS[index].id }) });

      const running = (await screen.findByText(text)).closest('li')!;

      expect(running).toHaveAttribute('aria-current', 'step');
      expect(within(running).getByText(`${index + 1}`)).toBeInTheDocument();
      expect(
        within(running).getByRole('progressbar', { name: STEPS[index].title })
      ).not.toHaveAttribute('aria-valuenow');
      expect(states()).toEqual(expectedStates);
      expect(
        stepItems().map(item => within(item).getByText(/^(Down|Inst|Start )/))
      ).toHaveLength(4);
      expect(
        screen.getByRole('button', { name: 'Setting up...' })
      ).toBeDisabled();
      expect(screen.getByRole('status')).toHaveTextContent(
        `Step ${index + 1} of 4: ${STEPS[index].title}`
      );
    }
  );

  it.each([0, 1, 2, 3])(
    'shows a failure in the step with index %i and continues from there',
    async index => {
      const user = userEvent.setup();
      const { setupCalls } = await renderSetup({
        current: engineSetup({
          status: 'Failed',
          step: STEPS[index].id,
          error: 'The network connection was lost',
        }),
      });

      const failed = (
        await screen.findByText('The network connection was lost')
      ).closest('li')!;

      expect(stepItems().indexOf(failed)).toBe(index);
      expect(
        within(failed).getByText('This step did not finish')
      ).toBeInTheDocument();
      expect(states()).toEqual(
        STEPS.map((_, step) =>
          step < index ? 'Done' : step === index ? 'Failed' : 'Waiting'
        )
      );
      expect(screen.getByText('Finished steps are kept.')).toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(
        `Step ${index + 1} of 4 failed`
      );

      await user.click(screen.getByRole('button', { name: 'Continue setup' }));

      expect(setupCalls()).toBe(1);
      expect(
        screen.queryByText('This step did not finish')
      ).not.toBeInTheDocument();
    }
  );

  it('says that every step is done when the setup completes', async () => {
    await renderSetup({ current: engineSetup({ step: 'StartVm' }) });
    await screen.findByRole('list');

    await announceSetup({ status: 'Complete', step: 'StartVm' });

    expect(states()).toEqual(['Done', 'Done', 'Done', 'Done']);
    expect(
      screen.getByRole('button', { name: 'Setting up...' })
    ).toBeDisabled();
  });

  it('shows why the setup did not start and lets the user try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    await renderSetup({
      start: () => Promise.reject('Could not determine home directory'),
    });

    await user.click(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    );

    const reason = await screen.findByText(
      'Could not determine home directory'
    );
    expect(reason.closest('[data-tone]')).toHaveAttribute(
      'data-tone',
      'danger'
    );
    expect(
      screen.getByRole('button', { name: 'Set up Nookat Engine' })
    ).toBeEnabled();
  });

  it('keeps the logs closed until the user opens them', async () => {
    const user = userEvent.setup();
    await renderSetup({
      current: engineSetup({ logs: ['[INFO] Unpacking'] }),
    });
    const logs = await screen.findByRole('button', { name: 'Logs' });
    expect(logs).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('[INFO] Unpacking')).not.toBeInTheDocument();

    await user.click(logs);

    expect(screen.getByRole('log')).toHaveTextContent('[INFO] Unpacking');
  });

  it('announces a new step but not every percentage', async () => {
    await renderSetup();
    const status = screen.getByRole('status');
    const downloading = (received_bytes: number) => ({
      download: {
        component: 'Lima 2.2.1',
        received_bytes,
        total_bytes: 161_234_729,
      },
    });

    await announceSetup(downloading(21_400_000));
    const announced = status.textContent;
    await announceSetup(downloading(80_000_000));

    expect(announced).toBe('Step 1 of 4: Download the programs');
    expect(status).toHaveTextContent(announced!);
    await announceSetup({ step: 'InstallPrograms' });
    expect(status).toHaveTextContent('Step 2 of 4: Install the programs');
  });

  it('offers no way back during a setup and blocks its buttons while going back', () => {
    recordCommands({ get_binary_install_plan: () => ENGINE_PROGRAMS_PLAN });
    const stay = { name: 'Stay on OrbStack' };
    const setupWithAWayBack = (setup: EngineSetup, isPending: boolean) => (
      <NookatEngineSetup
        setup={setup}
        isBusy={setup.status === 'Running'}
        commandError={null}
        start={async () => {}}
        wayBack={{ engineName: 'OrbStack', isPending, onStay: () => {} }}
      />
    );
    const { rerender } = render(setupWithAWayBack(engineSetup(), false));
    expect(screen.queryByRole('button', stay)).not.toBeInTheDocument();

    rerender(setupWithAWayBack(engineSetup({ status: 'Failed' }), true));

    expect(screen.getByRole('button', stay)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Continue setup' })
    ).toBeDisabled();
  });
});
