import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DestructiveConfirmDialog } from './destructive-confirm-dialog';

type Props = ComponentProps<typeof DestructiveConfirmDialog>;

function renderDialog(overrides: Partial<Props> = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <DestructiveConfirmDialog
      open
      onOpenChange={onOpenChange}
      title="Delete this volume?"
      consequence="Its data is deleted. This cannot be undone."
      items={[{ id: 'pgdata', name: 'pgdata', note: '1.2 GB' }]}
      itemsLabel="Volumes to delete"
      confirmText="Delete Volume"
      pendingText="Deleting..."
      isPending={false}
      onConfirm={onConfirm}
      {...overrides}
    />
  );
  return { onConfirm, onOpenChange, dialog: screen.getByRole('dialog') };
}

describe('DestructiveConfirmDialog', () => {
  it('names the consequence and every object it removes', () => {
    const { dialog } = renderDialog();

    expect(dialog).toHaveAccessibleName('Delete this volume?');
    expect(dialog).toHaveAccessibleDescription(
      'Its data is deleted. This cannot be undone.'
    );
    const list = within(dialog).getByRole('list', {
      name: 'Volumes to delete',
    });
    expect(within(list).getByText('pgdata')).toBeInTheDocument();
    expect(within(list).getByText('1.2 GB')).toBeInTheDocument();
  });

  it('confirms with the destructive button and cancels without confirming', async () => {
    const user = userEvent.setup();
    const { onConfirm, onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete Volume' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('confirms only once the phrase is typed exactly, and then on Enter', async () => {
    const user = userEvent.setup();
    const { onConfirm } = renderDialog({ confirmPhrase: 'pgdata' });
    const confirm = screen.getByRole('button', { name: 'Delete Volume' });
    const phrase = screen.getByLabelText('Type pgdata to confirm');

    expect(confirm).toBeDisabled();
    await user.type(phrase, 'pgdat{Enter}');
    expect(confirm).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.type(phrase, 'a{Enter}');
    expect(confirm).toBeEnabled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cannot confirm when nothing would be removed, and says so', () => {
    renderDialog({
      items: [],
      emptyMessage: 'No unused anonymous volumes to remove.',
      confirmText: 'Nothing to Remove',
      confirmPhrase: 'pgdata',
    });

    expect(
      screen.getByText('No unused anonymous volumes to remove.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Nothing to Remove' })
    ).toBeDisabled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('lists what it keeps apart from what it removes', () => {
    const { dialog } = renderDialog({
      kept: {
        heading: 'Kept because a container uses it',
        label: 'Volumes in use',
        items: [{ id: 'cache', name: 'cache', detail: 'Used by redis' }],
      },
    });

    expect(
      within(dialog).getByText('Kept because a container uses it')
    ).toBeInTheDocument();
    const kept = within(dialog).getByRole('list', { name: 'Volumes in use' });
    expect(within(kept).getByText('cache')).toBeInTheDocument();
    expect(within(kept).getByText('Used by redis')).toBeInTheDocument();
  });

  it('shows the pending label and blocks a second confirm while it runs', async () => {
    const user = userEvent.setup();
    const { onConfirm } = renderDialog({ isPending: true });

    const pending = screen.getByRole('button', { name: 'Deleting...' });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
