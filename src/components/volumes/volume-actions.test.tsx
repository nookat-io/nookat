import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VolumeActions } from './volume-actions';
import { Volume, VolumeScope, VolumeSizes } from './volume-types';
import { VolumeUsers } from './volume-utils';
import { FailureReasons } from '../common/failure-reasons';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

function mockVolumeCommands(
  handlers: Partial<Record<string, (args: Record<string, unknown>) => unknown>>
) {
  mockIPC((cmd, args) => {
    const handler = handlers[cmd];
    if (!handler) {
      throw new Error(`Unexpected command ${cmd}`);
    }
    return handler(args as Record<string, unknown>);
  });
}

const ANONYMOUS = { 'com.docker.volume.anonymous': '' };
const GENERATED_NAME =
  '3f9c2a7be41d8e6f0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6071';

const aVolume = (
  name: string,
  { inUse = false, labels = {} as Record<string, string> } = {}
): Volume => ({
  name,
  driver: 'local',
  mountpoint: `/var/lib/docker/volumes/${name}/_data`,
  labels,
  scope: VolumeScope.Local,
  options: {},
  in_use: inUse,
});

const VOLUMES = [
  aVolume('pgdata', { inUse: true }),
  aVolume('uploads'),
  aVolume('cache'),
  aVolume('a'),
  aVolume('b'),
  aVolume('c'),
  aVolume(GENERATED_NAME, { labels: ANONYMOUS }),
  aVolume('labelled-anonymous', { labels: ANONYMOUS }),
  aVolume('anonymous-in-use', { inUse: true, labels: ANONYMOUS }),
];

const SIZES: VolumeSizes = {
  pgdata: 1_840_000_000,
  uploads: 734_000_000,
  [GENERATED_NAME]: 12_000,
};

const USERS: VolumeUsers = { pgdata: ['shop-db', 'shop-db-backup'] };

const IN_USE = 'Failed to remove volume b: volume is in use';

function renderActions(selectedVolumes: string[], onSelectionChange = vi.fn()) {
  render(
    <VolumeActions
      selectedVolumes={selectedVolumes}
      volumes={VOLUMES}
      sizes={SIZES}
      users={USERS}
      onSelectionChange={onSelectionChange}
    />
  );
  return onSelectionChange;
}

const listedIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map(item => item.textContent);

async function deleteSelection(phrase?: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  if (phrase) {
    await user.type(screen.getByLabelText(/to confirm/), phrase);
  }
  return user;
}

describe('volume actions', () => {
  beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('asks before deleting the selected volumes and names each one with its size', async () => {
    mockVolumeCommands({});
    renderActions(['uploads', 'cache']);

    await deleteSelection();

    const dialog = screen.getByRole('dialog', { name: 'Delete 2 volumes?' });
    expect(dialog).toHaveTextContent(
      'The volumes are deleted with every file in them. This cannot be undone.'
    );
    expect(
      listedIn(within(dialog).getByRole('list', { name: 'Volumes to delete' }))
    ).toEqual(['uploads700 MB', 'cache']);
  });

  it('deletes named volumes only after the phrase is typed', async () => {
    const remove = vi.fn(() => ({
      succeeded: ['uploads', 'cache'],
      failed: [],
    }));
    mockVolumeCommands({ bulk_remove_volumes: remove });
    renderActions(['uploads', 'cache']);

    const user = await deleteSelection('delete 2 volume');
    const confirm = screen.getByRole('button', { name: 'Delete 2 Volumes' });
    expect(confirm).toBeDisabled();

    await user.type(screen.getByLabelText(/to confirm/), 's');
    expect(confirm).toBeEnabled();
    await user.keyboard('{Enter}');

    expect(remove).toHaveBeenCalledWith({ names: ['uploads', 'cache'] });
  });

  it('asks for the name before deleting one named volume', async () => {
    mockVolumeCommands({});
    renderActions(['uploads']);

    await deleteSelection();

    expect(
      screen.getByRole('dialog', { name: 'Delete this volume?' })
    ).toHaveTextContent('Type uploads to confirm');
  });

  it('deletes anonymous volumes without asking for a phrase', async () => {
    const remove = vi.fn(() => ({
      succeeded: [GENERATED_NAME, 'labelled-anonymous'],
      failed: [],
    }));
    mockVolumeCommands({ bulk_remove_volumes: remove });
    renderActions([GENERATED_NAME, 'labelled-anonymous']);

    const user = await deleteSelection();
    expect(screen.queryByLabelText(/to confirm/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete 2 Volumes' }));

    expect(remove).toHaveBeenCalledWith({
      names: [GENERATED_NAME, 'labelled-anonymous'],
    });
  });

  it('keeps the volumes a container uses and names those containers', async () => {
    const remove = vi.fn(() => ({ succeeded: ['uploads'], failed: [] }));
    mockVolumeCommands({ bulk_remove_volumes: remove });
    const onSelectionChange = renderActions(['pgdata', 'uploads']);

    const user = await deleteSelection('uploads');

    const dialog = screen.getByRole('dialog', { name: 'Delete this volume?' });
    expect(
      listedIn(within(dialog).getByRole('list', { name: 'Volumes to delete' }))
    ).toEqual(['uploads700 MB']);
    expect(dialog).toHaveTextContent('Kept because a container uses it');
    expect(
      listedIn(within(dialog).getByRole('list', { name: 'Volumes in use' }))
    ).toEqual(['pgdata1.7 GBUsed by shop-db, shop-db-backup']);

    await user.click(screen.getByRole('button', { name: 'Delete Volume' }));

    expect(remove).toHaveBeenCalledWith({ names: ['uploads'] });
    expect(onSelectionChange).toHaveBeenCalledWith(['pgdata']);
  });

  it('deletes nothing when every selected volume is in use', async () => {
    mockVolumeCommands({});
    renderActions(['pgdata', 'anonymous-in-use']);

    await deleteSelection();

    const dialog = screen.getByRole('dialog', {
      name: 'These volumes are in use',
    });
    expect(dialog).toHaveTextContent(
      'Docker deletes a volume only when no container uses it, running or stopped. Delete those containers first.'
    );
    expect(dialog).not.toHaveTextContent('Kept because');
    expect(
      listedIn(within(dialog).getByRole('list', { name: 'Volumes in use' }))
    ).toEqual([
      'pgdata1.7 GBUsed by shop-db, shop-db-backup',
      'anonymous-in-useUsed by a container',
    ]);
    expect(
      within(dialog).getByRole('button', { name: 'Nothing to Delete' })
    ).toBeDisabled();
  });

  it('keeps the volumes when the delete is cancelled', async () => {
    mockVolumeCommands({});
    const onSelectionChange = renderActions(['uploads']);

    const user = await deleteSelection();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps only the volumes it could not delete selected', async () => {
    mockVolumeCommands({
      bulk_remove_volumes: () => ({
        succeeded: ['a', 'c'],
        failed: [{ id: 'b', error: IN_USE }],
      }),
    });
    const onSelectionChange = renderActions(['a', 'b', 'c']);

    const user = await deleteSelection('delete 3 volumes');
    await user.click(screen.getByRole('button', { name: 'Delete 3 Volumes' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to delete 1 of 3 volumes',
      {
        description: <FailureReasons reasons={[IN_USE]} />,
      }
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onSelectionChange).toHaveBeenCalledWith(['b']);
  });

  it('clears the selection after deleting every volume', async () => {
    mockVolumeCommands({
      bulk_remove_volumes: () => ({ succeeded: ['a', 'b'], failed: [] }),
    });
    const onSelectionChange = renderActions(['a', 'b']);

    const user = await deleteSelection('delete 2 volumes');
    await user.click(screen.getByRole('button', { name: 'Delete 2 Volumes' }));

    expect(toast.success).toHaveBeenCalledWith('Deleted 2 volumes');
    expect(toast.error).not.toHaveBeenCalled();
    expect(onSelectionChange).toHaveBeenCalledWith([]);
  });

  it('reports why the engine could not be reached and keeps the selection', async () => {
    mockVolumeCommands({
      bulk_remove_volumes: () => Promise.reject('Docker not found'),
    });
    const onSelectionChange = renderActions(['a', 'b']);

    const user = await deleteSelection('delete 2 volumes');
    await user.click(screen.getByRole('button', { name: 'Delete 2 Volumes' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to delete 2 volumes: Docker not found'
    );
    expect(onSelectionChange).not.toHaveBeenCalledWith([]);
  });

  it('names the unused anonymous volumes a prune removes before pruning', async () => {
    const user = userEvent.setup();
    const prune = vi.fn(() => ({
      volumes_deleted: [GENERATED_NAME, 'labelled-anonymous'],
      space_reclaimed: 12_000,
    }));
    mockVolumeCommands({ prune_volumes: prune });
    renderActions([]);

    await user.click(screen.getByRole('button', { name: 'Prune Unused' }));

    const dialog = screen.getByRole('dialog', {
      name: 'Prune anonymous volumes?',
    });
    expect(
      listedIn(within(dialog).getByRole('list', { name: 'Volumes to remove' }))
    ).toEqual([`${GENERATED_NAME}11.7 KB`, 'labelled-anonymous']);
    expect(prune).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Remove 2 Volumes' }));

    expect(prune).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
