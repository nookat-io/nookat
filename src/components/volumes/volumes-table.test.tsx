import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCommands } from '../../tests/containers';
import { VolumesTable } from './volumes-table';
import { Volume, VolumeScope, VolumeSizes } from './volume-types';
import { VolumeUsers } from './volume-utils';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const volumeNamed = (name: string): Volume => ({
  name,
  driver: 'local',
  mountpoint: `/var/lib/docker/volumes/${name}/_data`,
  labels: {},
  scope: VolumeScope.Local,
  options: {},
  in_use: name.startsWith('used-'),
});

const renderTable = (
  names: string[],
  sizes: VolumeSizes,
  users: VolumeUsers = {}
) =>
  render(
    <VolumesTable
      selectedVolumes={[]}
      onSelectionChange={() => {}}
      volumes={names.map(volumeNamed)}
      sizes={sizes}
      users={users}
      emptyState={null}
    />
  );

const rowOf = (name: string) =>
  screen.getByRole('cell', { name }).closest('tr') as HTMLElement;

const volumeNamesInOrder = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map(row => within(row).getAllByRole('cell')[1].textContent);

describe('VolumesTable sizes', () => {
  const sizes = { alpha: 52428800, beta: 2048 };

  it('shows the size the daemon measured, and a dash when it did not', () => {
    renderTable(['alpha', 'beta', 'gamma'], sizes);

    expect(within(rowOf('alpha')).getByText('50 MB')).toBeInTheDocument();
    expect(within(rowOf('beta')).getByText('2 KB')).toBeInTheDocument();
    expect(within(rowOf('gamma')).getByText('-')).toBeInTheDocument();
  });

  it('sorts by size with unmeasured volumes last', async () => {
    const user = userEvent.setup();
    renderTable(['alpha', 'beta', 'gamma'], sizes);

    await user.click(screen.getByRole('columnheader', { name: 'Size' }));

    expect(volumeNamesInOrder()).toEqual(['beta', 'alpha', 'gamma']);
  });

  it('shows a dash for an unmeasured volume named like an object property', async () => {
    const user = userEvent.setup();
    renderTable(['constructor', 'beta'], sizes);

    expect(within(rowOf('constructor')).getByText('-')).toBeInTheDocument();

    await user.click(screen.getByRole('columnheader', { name: 'Size' }));
    expect(volumeNamesInOrder()).toEqual(['beta', 'constructor']);
  });
});

describe('VolumesTable row delete', () => {
  beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
  });

  async function chooseDelete(name: string) {
    const user = userEvent.setup();
    await user.click(
      within(rowOf(name)).getByRole('button', { name: 'Volume actions' })
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    return user;
  }

  it('asks before deleting a volume and names it with its size', async () => {
    const sent = recordCommands({});
    renderTable(['pgdata', 'uploads'], { pgdata: 52428800 });

    await chooseDelete('pgdata');

    const dialog = screen.getByRole('dialog', { name: 'Delete this volume?' });
    expect(dialog).toHaveTextContent(
      'The volume is deleted with every file in it. This cannot be undone.'
    );
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['pgdata50 MB']);
    expect(sent).toEqual([]);
  });

  it('does not offer to delete a volume a container uses, and says how many use it', async () => {
    recordCommands({});
    renderTable(['used-db', 'used-cache'], {}, { 'used-db': ['api', 'db'] });
    const user = userEvent.setup();

    await user.click(
      within(rowOf('used-db')).getByRole('button', { name: 'Volume actions' })
    );
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByText('Used by 2 containers')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(
      within(rowOf('used-cache')).getByRole('button', {
        name: 'Volume actions',
      })
    );
    expect(screen.getByText('Used by a container')).toBeInTheDocument();
  });

  it('keeps the volume when the delete is cancelled', async () => {
    const sent = recordCommands({});
    renderTable(['pgdata'], {});

    const user = await chooseDelete('pgdata');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('deletes the volume once confirmed', async () => {
    const sent = recordCommands({ remove_volume: () => null });
    renderTable(['pgdata', 'uploads'], {});

    const user = await chooseDelete('uploads');
    const confirm = screen.getByRole('button', { name: 'Delete Volume' });
    expect(confirm).toBeDisabled();
    await user.type(
      screen.getByLabelText('Type uploads to confirm'),
      'uploads'
    );
    await user.click(confirm);

    expect(sent).toEqual([{ cmd: 'remove_volume', args: { name: 'uploads' } }]);
    expect(toast.success).toHaveBeenCalledWith('Deleted volume');
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it('gives the focus back to the row menu when the dialog closes', async () => {
    recordCommands({});
    renderTable(['pgdata'], {});

    const user = await chooseDelete('pgdata');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      within(rowOf('pgdata')).getByRole('button', { name: 'Volume actions' })
    ).toHaveFocus();
  });
});
