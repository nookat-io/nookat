import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContainerActions } from './container-actions';
import { Container, ContainerState } from './container-types';
import { CommandHandlers, recordCommands } from '../../tests/containers';
import { FailureReasons } from '../common/failure-reasons';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const mockContainerCommands = (handlers: CommandHandlers) => {
  recordCommands(handlers);
};

const containersIn = (state: ContainerState): Container[] =>
  ['a', 'b', 'c'].map(id => ({ id, names: [`/${id}`], state }));

const failingFor = (failingId: string, error: string) => () => ({
  succeeded: ['a', 'b', 'c'].filter(id => id !== failingId),
  failed: [{ id: failingId, error }],
});

describe('container actions', () => {
  beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('reports the containers it could not stop and how many of the selection failed', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_stop_containers: failingFor('b', 'Failed to stop container: boom'),
    });
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Running)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to stop 1 of 3 containers',
      {
        description: (
          <FailureReasons reasons={['b: Failed to stop container: boom']} />
        ),
      }
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('names the containers behind each distinct reason', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_start_containers: () => ({
        succeeded: [],
        failed: [
          { id: 'a', error: 'port is already allocated' },
          { id: 'b', error: 'port is already allocated' },
          { id: 'c', error: 'no such image' },
        ],
      }),
    });
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Created)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Start' }));

    expect(toast.error).toHaveBeenCalledWith('Failed to start 3 containers', {
      description: (
        <FailureReasons
          reasons={['a, b: port is already allocated', 'c: no such image']}
        />
      ),
    });
  });

  it('names a container by its short id when it has no name', async () => {
    const user = userEvent.setup();
    const unnamedId = 'f'.repeat(12) + '0'.repeat(52);
    const containers: Container[] = [
      ...containersIn(ContainerState.Running).slice(0, 2),
      { id: unnamedId, names: [], state: ContainerState.Running },
    ];
    mockContainerCommands({
      bulk_stop_containers: () => ({
        succeeded: ['a', 'b'],
        failed: [{ id: unnamedId, error: 'boom' }],
      }),
    });
    render(
      <ContainerActions
        selectedContainers={['a', 'b', unnamedId]}
        containers={containers}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to stop 1 of 3 containers',
      {
        description: <FailureReasons reasons={['ffffffffffff: boom']} />,
      }
    );
  });

  it('confirms the action when every container succeeds', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_stop_containers: () => ({
        succeeded: ['a', 'b', 'c'],
        failed: [],
      }),
    });
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Running)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(toast.success).toHaveBeenCalledWith('Stopped 3 containers');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('keeps only the containers it could not delete selected', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_remove_containers: failingFor(
        'b',
        'Failed to remove container: conflict'
      ),
    });
    const onSelectionChange = vi.fn();
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Exited)}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      screen.getByRole('button', { name: 'Delete 3 Containers' })
    );

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to remove 1 of 3 containers',
      {
        description: (
          <FailureReasons
            reasons={['b: Failed to remove container: conflict']}
          />
        ),
      }
    );
    expect(onSelectionChange).toHaveBeenCalledWith(['b']);
  });

  it('clears the selection after deleting every container', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_remove_containers: () => ({
        succeeded: ['a', 'b', 'c'],
        failed: [],
      }),
    });
    const onSelectionChange = vi.fn();
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Exited)}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      screen.getByRole('button', { name: 'Delete 3 Containers' })
    );

    expect(toast.success).toHaveBeenCalledWith('Removed 3 containers');
    expect(onSelectionChange).toHaveBeenCalledWith([]);
  });

  it('reports why the engine could not be reached and keeps the selection', async () => {
    const user = userEvent.setup();
    mockContainerCommands({
      bulk_remove_containers: () => Promise.reject('Docker not found'),
    });
    const onSelectionChange = vi.fn();
    render(
      <ContainerActions
        selectedContainers={['a', 'b', 'c']}
        containers={containersIn(ContainerState.Exited)}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      screen.getByRole('button', { name: 'Delete 3 Containers' })
    );

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to remove 3 containers: Docker not found'
    );
    expect(onSelectionChange).not.toHaveBeenCalledWith([]);
  });

  describe('when a selected container is running', () => {
    const webAndOld: Container[] = [
      { id: 'web', names: ['/web'], state: ContainerState.Running },
      { id: 'old', names: ['/old'], state: ContainerState.Exited },
    ];

    const renderWithRunningSelection = () => {
      const forceRemove = vi.fn(() => ({
        succeeded: ['web', 'old'],
        failed: [],
      }));
      mockContainerCommands({ bulk_force_remove_containers: forceRemove });
      const onSelectionChange = vi.fn();
      render(
        <ContainerActions
          selectedContainers={['web', 'old']}
          containers={webAndOld}
          onSelectionChange={onSelectionChange}
        />
      );
      return { forceRemove, onSelectionChange };
    };

    it('labels the toolbar delete Force Delete when a selected container is running', () => {
      renderWithRunningSelection();

      expect(
        screen.getByRole('button', { name: 'Force Delete' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Delete' })
      ).not.toBeInTheDocument();
    });

    it('asks before force deleting and names the running containers', async () => {
      const user = userEvent.setup();
      const { forceRemove } = renderWithRunningSelection();

      await user.click(screen.getByRole('button', { name: 'Force Delete' }));

      const dialog = screen.getByRole('dialog', {
        name: 'Force delete 2 containers?',
      });
      expect(
        within(dialog)
          .getAllByRole('listitem')
          .map(item => item.textContent)
      ).toEqual(['webRunning', 'old']);
      expect(forceRemove).not.toHaveBeenCalled();
    });

    it('sends nothing when the force delete is cancelled', async () => {
      const user = userEvent.setup();
      const { forceRemove, onSelectionChange } = renderWithRunningSelection();

      await user.click(screen.getByRole('button', { name: 'Force Delete' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(forceRemove).not.toHaveBeenCalled();
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it('force deletes the selection once confirmed', async () => {
      const user = userEvent.setup();
      const { forceRemove, onSelectionChange } = renderWithRunningSelection();

      await user.click(screen.getByRole('button', { name: 'Force Delete' }));
      await user.click(
        screen.getByRole('button', { name: 'Force Delete 2 Containers' })
      );

      expect(forceRemove).toHaveBeenCalledWith({ ids: ['web', 'old'] });
      expect(toast.success).toHaveBeenCalledWith('Removed 2 containers');
      expect(onSelectionChange).toHaveBeenCalledWith([]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps asking, without force, when the running container stops while the dialog is open', async () => {
      const user = userEvent.setup();
      const remove = vi.fn(() => ({ succeeded: ['web', 'old'], failed: [] }));
      mockContainerCommands({ bulk_remove_containers: remove });
      const webExited: Container[] = webAndOld.map(container => ({
        ...container,
        state: ContainerState.Exited,
      }));
      const { rerender } = render(
        <ContainerActions
          selectedContainers={['web', 'old']}
          containers={webAndOld}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Force Delete' }));
      rerender(
        <ContainerActions
          selectedContainers={['web', 'old']}
          containers={webExited}
        />
      );

      expect(
        screen.getByRole('dialog', { name: 'Delete 2 containers?' })
      ).toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Delete 2 Containers' })
      );
      expect(remove).toHaveBeenCalledWith({ ids: ['web', 'old'] });
    });
  });

  it('asks before deleting several stopped containers and names them', async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => ({ succeeded: ['a', 'b'], failed: [] }));
    mockContainerCommands({ bulk_remove_containers: remove });
    render(
      <ContainerActions
        selectedContainers={['a', 'b']}
        containers={containersIn(ContainerState.Exited)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', {
      name: 'Delete 2 containers?',
    });
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['a', 'b']);
    expect(remove).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deletes one stopped container without asking', async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => ({ succeeded: ['a'], failed: [] }));
    mockContainerCommands({ bulk_remove_containers: remove });
    render(
      <ContainerActions
        selectedContainers={['a']}
        containers={containersIn(ContainerState.Exited)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(remove).toHaveBeenCalledWith({ ids: ['a'] });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('when the selection mixes container states', () => {
    const mixed: Container[] = [
      { id: 'web', names: ['/web'], state: ContainerState.Running },
      { id: 'old', names: ['/old'], state: ContainerState.Exited },
      { id: 'nap', names: ['/nap'], state: ContainerState.Paused },
      { id: 'gone', names: ['/gone'], state: ContainerState.Removing },
    ];

    const renderMixedSelection = () =>
      render(
        <ContainerActions
          selectedContainers={mixed.map(container => container.id)}
          containers={mixed}
        />
      );

    it('offers every action that fits part of the selection', () => {
      mockContainerCommands({});
      renderMixedSelection();

      expect(
        screen.getAllByRole('button').map(button => button.textContent)
      ).toEqual([
        'Start',
        'Stop',
        'Pause',
        'Resume',
        'Restart',
        'Force Delete',
      ]);
    });

    it('sends an action only for the containers it fits and reports the others as skipped', async () => {
      const user = userEvent.setup();
      const start = vi.fn(({ ids }: Record<string, unknown>) => ({
        succeeded: ids,
        failed: [],
      }));
      mockContainerCommands({ bulk_start_containers: start });
      renderMixedSelection();

      await user.click(screen.getByRole('button', { name: 'Start' }));

      expect(start).toHaveBeenCalledWith({ ids: ['old'] });
      expect(toast.success).toHaveBeenCalledWith('Started container', {
        description: 'Skipped 1 running, 1 paused, 1 removing',
      });
    });

    it('lists the skipped containers after the reasons of a failure', async () => {
      const user = userEvent.setup();
      mockContainerCommands({
        bulk_stop_containers: () => ({
          succeeded: [],
          failed: [{ id: 'web', error: 'boom' }],
        }),
      });
      renderMixedSelection();

      await user.click(screen.getByRole('button', { name: 'Stop' }));

      expect(toast.error).toHaveBeenCalledWith('Failed to stop container', {
        description: (
          <FailureReasons
            reasons={['web: boom', 'Skipped 1 exited, 1 paused, 1 removing']}
          />
        ),
      });
    });

    it('force deletes every container that can be deleted after naming them', async () => {
      const user = userEvent.setup();
      const forceRemove = vi.fn(({ ids }: Record<string, unknown>) => ({
        succeeded: ids,
        failed: [],
      }));
      mockContainerCommands({ bulk_force_remove_containers: forceRemove });
      renderMixedSelection();

      await user.click(screen.getByRole('button', { name: 'Force Delete' }));
      const dialog = screen.getByRole('dialog', {
        name: 'Force delete 3 containers?',
      });
      expect(
        within(dialog)
          .getAllByRole('listitem')
          .map(item => item.textContent)
      ).toEqual(['webRunning', 'old', 'napPaused']);
      await user.click(
        within(dialog).getByRole('button', {
          name: 'Force Delete 3 Containers',
        })
      );

      expect(forceRemove).toHaveBeenCalledWith({ ids: ['web', 'old', 'nap'] });
      expect(toast.success).toHaveBeenCalledWith('Removed 3 containers', {
        description: 'Skipped 1 removing',
      });
    });
  });

  it('deletes a dead container without force and without asking', async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => ({ succeeded: ['a'], failed: [] }));
    mockContainerCommands({ bulk_remove_containers: remove });
    render(
      <ContainerActions
        selectedContainers={['a']}
        containers={[{ id: 'a', names: ['/a'], state: ContainerState.Dead }]}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(remove).toHaveBeenCalledWith({ ids: ['a'] });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('prunes stopped containers only after naming them', async () => {
    const user = userEvent.setup();
    const prune = vi.fn(() => null);
    mockContainerCommands({ prune_containers: prune });
    render(
      <ContainerActions
        selectedContainers={[]}
        containers={[
          { id: 'web', names: ['/web'], state: ContainerState.Running },
          { id: 'old', names: ['/old'], state: ContainerState.Exited },
          { id: 'nap', names: ['/nap'], state: ContainerState.Paused },
          { id: 'new', names: ['/new'], state: ContainerState.Created },
          { id: 'rip', names: ['/rip'], state: ContainerState.Dead },
        ]}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Prune Stopped' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Prune stopped containers?',
    });
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['oldExited', 'newCreated', 'ripDead']);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(prune).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Prune Stopped' }));
    await user.click(
      screen.getByRole('button', { name: 'Remove 3 Containers' })
    );

    expect(prune).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Pruned stopped containers');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('has nothing to prune when no container is stopped', async () => {
    const user = userEvent.setup();
    mockContainerCommands({});
    render(
      <ContainerActions
        selectedContainers={[]}
        containers={containersIn(ContainerState.Running)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Prune Stopped' }));

    expect(
      screen.getByText('No stopped containers to remove.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Nothing to Remove' })
    ).toBeDisabled();
  });
});
