import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VolumeActions } from './volume-actions';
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

const IN_USE = 'Failed to remove volume b: volume is in use';

describe('volume actions', () => {
  beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('asks before deleting the selected volumes and names each one', async () => {
    const user = userEvent.setup();
    mockVolumeCommands({});
    render(<VolumeActions selectedVolumes={['pgdata', 'uploads']} />);

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete 2 volumes?' });
    expect(dialog).toHaveTextContent(
      'The volumes are deleted with every file in them. This cannot be undone.'
    );
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['pgdata', 'uploads']);
  });

  it('keeps the volumes when the delete is cancelled', async () => {
    const user = userEvent.setup();
    mockVolumeCommands({});
    const onSelectionChange = vi.fn();
    render(
      <VolumeActions
        selectedVolumes={['pgdata']}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps only the volumes it could not delete selected', async () => {
    const user = userEvent.setup();
    mockVolumeCommands({
      bulk_remove_volumes: () => ({
        succeeded: ['a', 'c'],
        failed: [{ id: 'b', error: IN_USE }],
      }),
    });
    const onSelectionChange = vi.fn();
    render(
      <VolumeActions
        selectedVolumes={['a', 'b', 'c']}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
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
    const user = userEvent.setup();
    mockVolumeCommands({
      bulk_remove_volumes: () => ({ succeeded: ['a', 'b'], failed: [] }),
    });
    const onSelectionChange = vi.fn();
    render(
      <VolumeActions
        selectedVolumes={['a', 'b']}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete 2 Volumes' }));

    expect(toast.success).toHaveBeenCalledWith('Deleted 2 volumes');
    expect(toast.error).not.toHaveBeenCalled();
    expect(onSelectionChange).toHaveBeenCalledWith([]);
  });

  it('reports why the engine could not be reached and keeps the selection', async () => {
    const user = userEvent.setup();
    mockVolumeCommands({
      bulk_remove_volumes: () => Promise.reject('Docker not found'),
    });
    const onSelectionChange = vi.fn();
    render(
      <VolumeActions
        selectedVolumes={['a', 'b']}
        onSelectionChange={onSelectionChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete 2 Volumes' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Failed to delete 2 volumes: Docker not found'
    );
    expect(onSelectionChange).not.toHaveBeenCalledWith([]);
  });
});
