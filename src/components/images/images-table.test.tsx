import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ImagesTable } from './images-table';
import { Image } from './image-types';
import { recordCommands } from '../../tests/containers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const webImage: Image = {
  id: 'bbb',
  repository: 'web',
  tag: 'latest',
  image_id: 'bbb',
  created: 1_700_000_000,
  size: 1024,
  in_use: true,
  dangling: false,
};

function onlyCellSpan() {
  const body = screen.getAllByRole('rowgroup')[1];
  const cells = within(body).getAllByRole('cell');
  expect(cells).toHaveLength(1);
  return (cells[0] as HTMLTableCellElement).colSpan;
}

it('spans the error row across every header column', () => {
  render(
    <ImagesTable
      selectedImages={[]}
      onSelectionChange={() => {}}
      images={[]}
      error="Docker not found"
      emptyState={null}
    />
  );

  expect(screen.getAllByRole('columnheader')).toHaveLength(7);
  expect(onlyCellSpan()).toBe(7);
});

it('does not offer to delete an image a container uses', async () => {
  const user = userEvent.setup();
  const sent = recordCommands({});
  render(
    <ImagesTable
      selectedImages={[]}
      onSelectionChange={() => {}}
      images={[webImage]}
      emptyState={null}
    />
  );

  const row = screen.getByRole('row', { name: /web/ });
  await user.click(within(row).getByRole('button', { name: 'Image actions' }));

  const remove = await screen.findByRole('menuitem', { name: 'Delete' });
  expect(remove).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Used by a container')).toBeInTheDocument();
  await user.click(remove);
  expect(sent).toEqual([]);
});

it('deletes an unused image from the row menu without asking', async () => {
  const user = userEvent.setup();
  const sent = recordCommands({ delete_image: () => null });
  const onImagesDeleted = vi.fn();
  render(
    <ImagesTable
      selectedImages={[]}
      onSelectionChange={() => {}}
      images={[{ ...webImage, in_use: false }]}
      onImagesDeleted={onImagesDeleted}
      emptyState={null}
    />
  );

  const row = screen.getByRole('row', { name: /web/ });
  await user.click(within(row).getByRole('button', { name: 'Image actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(sent).toEqual([{ cmd: 'delete_image', args: { imageId: 'bbb' } }]);
  expect(onImagesDeleted).toHaveBeenCalledWith(['bbb']);
});
