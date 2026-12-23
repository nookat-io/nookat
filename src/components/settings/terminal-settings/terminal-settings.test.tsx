import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { toast } from 'sonner';
import { TerminalSettings } from './terminal-settings';
import { CliPluginState, DockerInTerminal, TerminalSetup } from './types';

const ENGINE_ENDPOINT = 'unix:///Users/me/.nookat/vm/nookat/docker.sock';

const ON_NOOKAT_ENGINE: DockerInTerminal = {
  context: 'nookat',
  endpoint: ENGINE_ENDPOINT,
  engine: 'nookat_engine',
};

const ON_ORBSTACK: DockerInTerminal = {
  context: 'orbstack',
  endpoint: 'unix:///Users/me/.orbstack/run/docker.sock',
  engine: 'another_engine',
};

const plugins = (compose: CliPluginState, buildx: CliPluginState) => [
  {
    name: 'docker-compose',
    path: '~/.docker/cli-plugins/docker-compose',
    state: compose,
  },
  {
    name: 'docker-buildx',
    path: '~/.docker/cli-plugins/docker-buildx',
    state: buildx,
  },
];

const NOT_CONNECTED: TerminalSetup = {
  nookat_engine_chosen: true,
  files: {
    connected: false,
    shell_files: [],
    plugins: plugins('can_be_linked', 'can_be_linked'),
  },
  shell_files_to_change: ['~/.zprofile', '~/.bash_profile'],
  docker: ON_ORBSTACK,
};

const CONNECTED: TerminalSetup = {
  nookat_engine_chosen: true,
  files: {
    connected: true,
    shell_files: ['~/.zprofile', '~/.bash_profile'],
    plugins: plugins('linked', 'linked'),
  },
  shell_files_to_change: [],
  docker: ON_NOOKAT_ENGINE,
};

const connectedWith = (
  compose: CliPluginState,
  buildx: CliPluginState = 'linked'
): TerminalSetup => ({
  ...CONNECTED,
  files: { ...CONNECTED.files, plugins: plugins(compose, buildx) },
});

type Answer = () => unknown;

function mockTerminal(
  initial: TerminalSetup | null,
  {
    connect = () => null,
    disconnect = () => null,
    afterwards = initial,
  }: {
    connect?: Answer;
    disconnect?: Answer;
    afterwards?: TerminalSetup | null;
  } = {}
) {
  const calls: string[] = [];
  let current = initial;
  const change = (answer: Answer) => {
    current = afterwards;
    return answer();
  };
  mockIPC(cmd => {
    calls.push(cmd);
    switch (cmd) {
      case 'get_terminal_setup':
        return current;
      case 'connect_terminal':
        return change(connect);
      case 'disconnect_terminal':
        return change(disconnect);
      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  });
  return { count: (cmd: string) => calls.filter(call => call === cmd).length };
}

const renderTerminal = () =>
  render(<TerminalSettings engineEndpoint={ENGINE_ENDPOINT} />);

const button = (name: string) => screen.findByRole('button', { name });

const changesInDialog = async () =>
  within(await screen.findByRole('dialog'))
    .getAllByRole('listitem')
    .map(item => item.textContent);

describe('TerminalSettings', () => {
  beforeEach(() => {
    vi.spyOn(toast, 'success');
  });

  it('shows nothing when Nookat Engine cannot be connected', async () => {
    const backend = mockTerminal(null);
    const { container } = renderTerminal();

    await waitFor(() => expect(backend.count('get_terminal_setup')).toBe(1));

    expect(container).toBeEmptyDOMElement();
  });

  it('names every change and makes none before the user agrees', async () => {
    const backend = mockTerminal(NOT_CONNECTED, { afterwards: CONNECTED });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));

    expect(await changesInDialog()).toEqual([
      'Create the Docker context "nookat" and make it the current one instead of "orbstack". Docker commands in every terminal then use Nookat Engine.',
      'Add ~/.nookat/bin to the end of the PATH in ~/.zprofile and ~/.bash_profile.',
      'Link Docker Compose and Docker Buildx in ~/.docker/cli-plugins.',
    ]);

    await user.click(await button('Cancel'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(backend.count('connect_terminal')).toBe(0);
  });

  it('connects after the user agrees and says that a new window is needed', async () => {
    const backend = mockTerminal(NOT_CONNECTED, { afterwards: CONNECTED });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Connect',
      })
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(
      screen.getByText(
        'docker commands in a new terminal window use Nookat Engine.'
      )
    ).toBeInTheDocument();
    expect(backend.count('connect_terminal')).toBe(1);
    expect(toast.success).toHaveBeenCalledWith('Terminal connected', {
      description: 'Open a new terminal window to use docker.',
    });
  });

  it('says which plugins stay and which one is broken', async () => {
    mockTerminal({
      ...NOT_CONNECTED,
      files: {
        ...NOT_CONNECTED.files,
        plugins: plugins('kept_existing', 'kept_broken_link'),
      },
      shell_files_to_change: ['~/.zprofile'],
    });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));

    const [, shellFile, ...pluginChanges] = await changesInDialog();
    expect(shellFile).toBe(
      'Add ~/.nookat/bin to the end of the PATH in ~/.zprofile.'
    );
    expect(pluginChanges).toEqual([
      'Keep the Docker Compose that you already have in ~/.docker/cli-plugins.',
      'Leave ~/.docker/cli-plugins/docker-buildx as it is. The link leads to a program that no longer exists, so docker buildx will not work until you delete it.',
    ]);
  });

  it('does not promise a context change that is already made', async () => {
    mockTerminal({ ...NOT_CONNECTED, docker: ON_NOOKAT_ENGINE });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));

    expect((await changesInDialog()).join()).not.toContain('context');
  });

  it('names no context when Docker did not name one', async () => {
    mockTerminal({ ...NOT_CONNECTED, docker: null });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));

    expect((await changesInDialog())[0]).toBe(
      'Create the Docker context "nookat" and make it the current one. Docker commands in every terminal then use Nookat Engine.'
    );
  });

  it('disconnects at once and names the context that docker uses again', async () => {
    const backend = mockTerminal(CONNECTED, { afterwards: NOT_CONNECTED });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Disconnect'));

    expect(await button('Connect')).toBeEnabled();
    expect(backend.count('disconnect_terminal')).toBe(1);
    expect(toast.success).toHaveBeenCalledWith('Terminal disconnected', {
      description: 'docker commands use the context "orbstack".',
    });
  });

  it('shows why connecting failed next to what was connected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockTerminal(NOT_CONNECTED, {
      connect: () => Promise.reject('docker context use nookat failed'),
      afterwards: { ...CONNECTED, docker: ON_ORBSTACK },
    });
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Connect'));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Connect',
      })
    );

    expect(
      await screen.findByText('docker context use nookat failed')
    ).toBeInTheDocument();
    expect(await button('Use Nookat Engine')).toBeEnabled();
    expect(await button('Disconnect')).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('offers to return docker to Nookat Engine after the user switched the context', async () => {
    const backend = mockTerminal(
      { ...CONNECTED, docker: ON_ORBSTACK },
      { afterwards: CONNECTED }
    );
    const user = userEvent.setup();
    renderTerminal();

    expect(
      await screen.findByText(
        'The current Docker context is "orbstack" (unix:///Users/me/.orbstack/run/docker.sock).'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();

    await user.click(await button('Use Nookat Engine'));

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(backend.count('connect_terminal')).toBe(1);
  });

  it('explains that a shell variable overrides the context', async () => {
    mockTerminal({
      ...CONNECTED,
      docker: {
        context: 'default',
        endpoint: 'tcp://build:2375',
        engine: 'set_by_the_shell',
      },
    });
    renderTerminal();

    expect(
      await screen.findByText(/Your shell sets DOCKER_HOST or DOCKER_CONTEXT/)
    ).toHaveTextContent('"default" (tcp://build:2375)');
    expect(
      screen.queryByRole('button', { name: 'Use Nookat Engine' })
    ).not.toBeInTheDocument();

    await userEvent.setup().click(await button('Check again'));

    expect(await button('Check again')).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    [
      connectedWith('kept_broken_link'),
      'docker compose does not work in your terminal',
      '~/.docker/cli-plugins/docker-compose is a link to a program that no longer exists. Delete it, and Nookat adds its own Docker Compose.',
      'Check again',
    ],
    [
      connectedWith('kept_broken_link', 'kept_broken_link'),
      'docker compose and docker buildx do not work in your terminal',
      '~/.docker/cli-plugins/docker-compose and ~/.docker/cli-plugins/docker-buildx are links to programs that no longer exist. Delete them, and Nookat adds its own Docker Compose and Docker Buildx.',
      'Check again',
    ],
    [
      connectedWith('can_be_linked'),
      'Docker Compose can be added to your terminal',
      'Nookat links it in ~/.docker/cli-plugins.',
      'Add it',
    ],
  ])(
    'offers to complete the plugins (%#)',
    async (setup, title, text, action) => {
      const backend = mockTerminal(setup, { afterwards: CONNECTED });
      const user = userEvent.setup();
      renderTerminal();

      expect(await screen.findByText(title)).toBeInTheDocument();
      expect(screen.getByText(text)).toBeInTheDocument();

      await user.click(await button(action));

      await waitFor(() =>
        expect(screen.queryByText(title)).not.toBeInTheDocument()
      );
      expect(backend.count('connect_terminal')).toBe(1);
    }
  );

  it('lets the user disconnect after choosing another engine', async () => {
    mockTerminal(
      { ...CONNECTED, nookat_engine_chosen: false },
      { afterwards: null }
    );
    const user = userEvent.setup();
    const { container } = renderTerminal();

    expect(
      await screen.findByText(/your terminal is still connected/)
    ).toBeInTheDocument();
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();

    await user.click(await button('Disconnect'));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('blocks a second click while the terminal is being connected', async () => {
    mockTerminal(
      { ...CONNECTED, docker: ON_ORBSTACK },
      { connect: () => new Promise(() => {}) }
    );
    const user = userEvent.setup();
    renderTerminal();

    await user.click(await button('Use Nookat Engine'));

    expect(await button('Use Nookat Engine')).toBeDisabled();
    expect(await button('Disconnect')).toBeDisabled();
  });

  it('shows why the terminal could not be read and reads it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const answers: Answer[] = [
      () => Promise.reject('~/.zprofile cannot be read'),
      () => NOT_CONNECTED,
    ];
    mockIPC(() => answers.shift()?.());
    const user = userEvent.setup();
    renderTerminal();

    expect(
      await screen.findByText('~/.zprofile cannot be read')
    ).toBeInTheDocument();
    await user.click(await button('Retry'));

    expect(await button('Connect')).toBeEnabled();
  });

  it('reads the setup again when Nookat connects to another engine', async () => {
    const backend = mockTerminal(null);
    const { rerender } = render(<TerminalSettings engineEndpoint={null} />);
    await waitFor(() => expect(backend.count('get_terminal_setup')).toBe(1));

    rerender(<TerminalSettings engineEndpoint={ENGINE_ENDPOINT} />);

    await waitFor(() => expect(backend.count('get_terminal_setup')).toBe(2));
  });
});
