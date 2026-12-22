import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aContainer,
  inComposeProject,
  recordCommands,
  succeedsFor,
} from '../../tests/containers';
import { Container, ContainerState } from './container-types';
import { ContainersTable } from './containers-table';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { Running, Exited, Created, Paused, Restarting, Removing, Dead } =
  ContainerState;

function renderTable(containers: Container[], selected: string[] = []) {
  const onSelectionChange = vi.fn();
  const view = render(
    <ContainersTable
      selectedContainers={selected}
      onSelectionChange={onSelectionChange}
      containers={containers}
      emptyState={null}
    />
  );
  return { ...view, onSelectionChange };
}

function SelectableTable({
  containers,
  onSelectionChange,
}: {
  containers: Container[];
  onSelectionChange: (selected: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <ContainersTable
      selectedContainers={selected}
      onSelectionChange={ids => {
        onSelectionChange(ids);
        setSelected(ids);
      }}
      containers={containers}
      emptyState={null}
    />
  );
}

const rowCheckbox = (name: string) =>
  screen.getByRole('checkbox', { name: `Select ${name}` });

const rowOf = (name: string) => rowCheckbox(name).closest('tr') as HTMLElement;

const listedNames = () =>
  screen
    .getAllByRole('checkbox', { name: /^Select (?!all containers$)/ })
    .map(checkbox =>
      checkbox.getAttribute('aria-label')?.replace('Select ', '')
    );

const menuItemNames = () =>
  screen.getAllByRole('menuitem').map(item => item.textContent);

async function openRowMenu(name: string) {
  const user = userEvent.setup();
  await user.click(
    within(rowOf(name)).getByRole('button', { name: 'Container actions' })
  );
  return user;
}

async function chooseRowAction(name: string, action: string) {
  const user = await openRowMenu(name);
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

async function openGroupMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Group actions' }));
  return user;
}

describe('ContainersTable', () => {
  beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([
    [Running, ['Stop', 'Pause', 'Restart', 'Terminal', 'Logs', 'Force Delete']],
    [Exited, ['Start', 'Logs', 'Delete']],
    [Created, ['Start', 'Logs', 'Delete']],
    [Paused, ['Resume', 'Logs', 'Force Delete']],
    [Restarting, ['Stop', 'Restart', 'Logs', 'Force Delete']],
    [Dead, ['Logs', 'Delete']],
    [Removing, ['Logs']],
  ])(
    'offers the row actions that fit the container state: %s',
    async (state, actions) => {
      recordCommands({});
      renderTable([aContainer('web', state)]);

      await openRowMenu('web');

      expect(menuItemNames()).toEqual(actions);
    }
  );

  it.each([
    ['Start', Exited, 'start_container', 'Started container'],
    ['Stop', Running, 'stop_container', 'Stopped container'],
    ['Pause', Running, 'pause_container', 'Paused container'],
    ['Resume', Paused, 'unpause_container', 'Resumed container'],
    ['Restart', Running, 'restart_container', 'Restarted container'],
    ['Terminal', Running, 'open_terminal', 'Terminal opened'],
  ])(
    'sends the command for each row action and confirms it: %s',
    async (action, state, command, confirmation) => {
      const sent = recordCommands({ [command]: () => null });
      renderTable([aContainer('web', state)]);

      await chooseRowAction('web', action);

      expect(sent).toEqual([{ cmd: command, args: { id: 'web-id' } }]);
      expect(toast.success).toHaveBeenCalledWith(confirmation);
    }
  );

  it('asks before force deleting a running container and names it', async () => {
    const sent = recordCommands({});
    renderTable([aContainer('web', Running)]);

    await chooseRowAction('web', 'Force Delete');

    const dialog = screen.getByRole('dialog', {
      name: 'Force delete this container?',
    });
    expect(dialog).toHaveTextContent('web');
    expect(dialog).toHaveTextContent('Running');
    expect(dialog).toHaveTextContent(
      'killed without a graceful shutdown and deleted with the files it wrote outside its volumes. Its volumes are kept.'
    );
    expect(sent).toEqual([]);
  });

  it('keeps a running container when its force delete is cancelled', async () => {
    const user = userEvent.setup();
    const sent = recordCommands({});
    renderTable([aContainer('web', Running)]);

    await chooseRowAction('web', 'Force Delete');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('gives the focus back to the row menu when the force delete dialog closes', async () => {
    recordCommands({});
    renderTable([aContainer('web', Running)]);

    await chooseRowAction('web', 'Force Delete');
    await userEvent.setup().keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      within(rowOf('web')).getByRole('button', { name: 'Container actions' })
    ).toHaveFocus();
  });

  it('force deletes a running container once confirmed', async () => {
    const user = userEvent.setup();
    const sent = recordCommands({ force_remove_container: () => null });
    renderTable([aContainer('web', Running)]);

    await chooseRowAction('web', 'Force Delete');
    await user.click(
      screen.getByRole('button', { name: 'Force Delete Container' })
    );

    expect(sent).toEqual([
      { cmd: 'force_remove_container', args: { id: 'web-id' } },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Removed container');
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it.each([
    [Paused, 'Paused'],
    [Restarting, 'Restarting'],
  ])(
    'asks before force deleting a %s container and force deletes it once confirmed',
    async (state, label) => {
      const user = userEvent.setup();
      const sent = recordCommands({ force_remove_container: () => null });
      renderTable([aContainer('web', state)]);

      await chooseRowAction('web', 'Force Delete');
      const dialog = screen.getByRole('dialog', {
        name: 'Force delete this container?',
      });
      expect(within(dialog).getByRole('listitem')).toHaveTextContent(
        `web${label}`
      );
      await user.click(
        within(dialog).getByRole('button', { name: 'Force Delete Container' })
      );

      expect(sent).toEqual([
        { cmd: 'force_remove_container', args: { id: 'web-id' } },
      ]);
    }
  );

  it.each([Exited, Dead])(
    'deletes a %s container without asking',
    async state => {
      const sent = recordCommands({ remove_container: () => null });
      renderTable([aContainer('old', state)]);

      await chooseRowAction('old', 'Delete');

      expect(sent).toEqual([
        { cmd: 'remove_container', args: { id: 'old-id' } },
      ]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  );

  it('reports why a row action failed', async () => {
    recordCommands({
      stop_container: () => Promise.reject('Docker not found'),
    });
    renderTable([aContainer('web', Running)]);

    await chooseRowAction('web', 'Stop');

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to stop container: Docker not found'
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('opens the logs of the container whose menu was used', async () => {
    recordCommands({ container_logs: () => [] });
    renderTable([aContainer('web', Running), aContainer('db', Running)]);

    await chooseRowAction('web', 'Logs');

    expect(
      await screen.findByRole('dialog', { name: 'Container Logs: web' })
    ).toBeInTheDocument();
  });

  it('folds a compose project into one collapsed group row', async () => {
    const user = userEvent.setup();
    recordCommands({});
    renderTable([
      aContainer('shop-web', Running, inComposeProject('shop')),
      aContainer('solo', Running),
      aContainer('shop-db', Running, inComposeProject('shop')),
    ]);

    expect(screen.getByText('shop')).toBeInTheDocument();
    expect(screen.getByText('2 containers')).toBeInTheDocument();
    expect(listedNames()).toEqual(['solo']);

    await user.click(screen.getByRole('button', { name: 'Expand shop' }));
    expect(listedNames()).toEqual(['shop-db', 'shop-web', 'solo']);

    await user.click(screen.getByRole('button', { name: 'Collapse shop' }));
    expect(listedNames()).toEqual(['solo']);
  });

  it('shows how many containers of a compose project run, with a breakdown on hover', () => {
    recordCommands({});
    renderTable([
      aContainer('shop-web', Running, inComposeProject('shop')),
      aContainer('shop-db', Running, inComposeProject('shop')),
      aContainer('shop-worker', Exited, inComposeProject('shop')),
    ]);

    const group = screen.getByRole('row', { name: /shop/ });
    expect(within(group).getByTitle('2 running, 1 exited')).toHaveTextContent(
      '2/3 running'
    );
  });

  it('shows the state of each container in sentence case', async () => {
    const user = userEvent.setup();
    recordCommands({});
    renderTable([
      aContainer('shop-web', Running, inComposeProject('shop')),
      aContainer('solo', Paused),
    ]);

    await user.click(screen.getByRole('button', { name: 'Expand shop' }));

    expect(
      within(screen.getByRole('row', { name: /solo/ })).getByText('Paused')
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /shop-web/ })).getByText('Running')
    ).toBeInTheDocument();
  });

  it('offers Start and Delete for a stopped group and sends them for the whole group', async () => {
    const sent = recordCommands({
      bulk_start_containers: succeedsFor,
      bulk_remove_containers: succeedsFor,
    });
    renderTable([
      aContainer('shop-api', Exited, inComposeProject('shop')),
      aContainer('shop-web', Exited, inComposeProject('shop')),
      aContainer('solo', Exited),
    ]);

    let user = await openGroupMenu();
    expect(menuItemNames()).toEqual(['Start', 'Delete']);
    await user.click(screen.getByRole('menuitem', { name: 'Start' }));

    user = await openGroupMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Delete 2 containers?',
    });
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['shop-api', 'shop-web']);
    expect(sent).toHaveLength(1);
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete 2 Containers' })
    );

    const ids = ['shop-api-id', 'shop-web-id'];
    expect(sent).toEqual([
      { cmd: 'bulk_start_containers', args: { ids } },
      { cmd: 'bulk_remove_containers', args: { ids } },
    ]);
  });

  it('sets Delete apart below a separator in the row menu', async () => {
    recordCommands({});
    renderTable([aContainer('web', Running)]);
    const user = userEvent.setup();

    await user.click(
      within(rowOf('web')).getByRole('button', { name: 'Container actions' })
    );

    const menu = screen.getByRole('menu');
    const entries = [...menu.children].map(entry =>
      entry.getAttribute('role') === 'separator'
        ? '---'
        : entry.textContent?.trim()
    );
    expect(entries.slice(-2)).toEqual(['---', 'Force Delete']);
  });

  it('offers Start, Stop and Force Delete for a mixed group and sends each for the containers it fits', async () => {
    const sent = recordCommands({
      bulk_start_containers: succeedsFor,
      bulk_stop_containers: succeedsFor,
      bulk_force_remove_containers: succeedsFor,
    });
    renderTable([
      aContainer('shop-api', Running, inComposeProject('shop')),
      aContainer('shop-web', Exited, inComposeProject('shop')),
      aContainer('solo', Running),
    ]);

    let user = await openGroupMenu();
    expect(menuItemNames()).toEqual(['Start', 'Stop', 'Force Delete']);
    await user.click(screen.getByRole('menuitem', { name: 'Start' }));

    user = await openGroupMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Stop' }));

    user = await openGroupMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Force Delete' }));
    await user.click(
      screen.getByRole('button', { name: 'Force Delete 2 Containers' })
    );

    expect(sent).toEqual([
      { cmd: 'bulk_start_containers', args: { ids: ['shop-web-id'] } },
      { cmd: 'bulk_stop_containers', args: { ids: ['shop-api-id'] } },
      {
        cmd: 'bulk_force_remove_containers',
        args: { ids: ['shop-api-id', 'shop-web-id'] },
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Started container', {
      description: 'Skipped 1 running',
    });
    expect(toast.success).toHaveBeenCalledWith('Stopped container', {
      description: 'Skipped 1 exited',
    });
  });

  it('asks before force deleting a group and names every container in it', async () => {
    const sent = recordCommands({});
    renderTable([
      aContainer('shop-api', Running, inComposeProject('shop')),
      aContainer('shop-web', Exited, inComposeProject('shop')),
    ]);

    const user = await openGroupMenu();
    await user.click(screen.getByRole('menuitem', { name: 'Force Delete' }));

    const dialog = screen.getByRole('dialog', {
      name: 'Force delete 2 containers?',
    });
    const items = within(dialog)
      .getAllByRole('listitem')
      .map(item => item.textContent);
    expect(items).toEqual(['shop-apiRunning', 'shop-web']);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);
    expect(screen.getByRole('button', { name: 'Group actions' })).toHaveFocus();
  });

  it('selects every container from the header checkbox, including those in collapsed groups', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <SelectableTable
        containers={[
          aContainer('shop-web', Running, inComposeProject('shop')),
          aContainer('solo', Running),
          aContainer('shop-db', Exited, inComposeProject('shop')),
        ]}
        onSelectionChange={onSelectionChange}
      />
    );
    const selectAll = screen.getByRole('checkbox', {
      name: 'Select all containers',
    });

    await user.click(selectAll);

    expect([...onSelectionChange.mock.lastCall![0]].sort()).toEqual([
      'shop-db-id',
      'shop-web-id',
      'solo-id',
    ]);
    expect(selectAll).toBeChecked();

    await user.click(selectAll);

    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
    expect(selectAll).not.toBeChecked();
  });

  it('adds and removes one container with its row checkbox', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <SelectableTable
        containers={[aContainer('web', Running), aContainer('db', Running)]}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(rowCheckbox('web'));
    expect(onSelectionChange).toHaveBeenLastCalledWith(['web-id']);
    expect(rowCheckbox('web')).toBeChecked();
    expect(rowCheckbox('db')).not.toBeChecked();

    await user.click(rowCheckbox('db'));
    expect(onSelectionChange).toHaveBeenLastCalledWith(['web-id', 'db-id']);

    await user.click(rowCheckbox('web'));
    expect(onSelectionChange).toHaveBeenLastCalledWith(['db-id']);
    expect(rowCheckbox('web')).not.toBeChecked();
  });

  it('drops selected containers that are no longer listed', () => {
    const web = aContainer('web', Running);
    const db = aContainer('db', Running);
    const { rerender, onSelectionChange } = renderTable(
      [web, db],
      ['web-id', 'db-id']
    );
    expect(onSelectionChange).not.toHaveBeenCalled();

    rerender(
      <ContainersTable
        selectedContainers={['web-id', 'db-id']}
        onSelectionChange={onSelectionChange}
        containers={[web]}
        emptyState={null}
      />
    );

    expect(onSelectionChange).toHaveBeenCalledWith(['web-id']);
  });

  it('sorts the rows by name and reverses them on a click on Name', async () => {
    const user = userEvent.setup();
    renderTable([
      aContainer('bravo', Running),
      aContainer('charlie', Running),
      aContainer('alpha', Running),
    ]);

    expect(listedNames()).toEqual(['alpha', 'bravo', 'charlie']);

    await user.click(screen.getByRole('columnheader', { name: 'Name' }));

    expect(listedNames()).toEqual(['charlie', 'bravo', 'alpha']);
  });

  it('shows the loading message, and the error with a Retry button that calls onRetry', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(
      <ContainersTable
        selectedContainers={[]}
        onSelectionChange={() => {}}
        containers={[]}
        isLoading
        emptyState="No containers yet"
      />
    );

    expect(screen.getByText('Loading containers...')).toBeInTheDocument();
    expect(screen.queryByText('No containers yet')).not.toBeInTheDocument();

    rerender(
      <ContainersTable
        selectedContainers={[]}
        onSelectionChange={() => {}}
        containers={[]}
        error="Cannot reach the engine"
        onRetry={onRetry}
        emptyState="No containers yet"
      />
    );

    expect(screen.getByText('Cannot reach the engine')).toBeInTheDocument();
    expect(screen.queryByText('No containers yet')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
