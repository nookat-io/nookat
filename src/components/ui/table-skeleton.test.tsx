import { render, screen, within } from '@testing-library/react';
import { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { ContainersTable } from '../containers/containers-table';
import { ImagesTable } from '../images/images-table';
import { NetworksTable } from '../networks/networks-table';
import { VolumesTable } from '../volumes/volumes-table';

const loadingTables: [string, ReactElement][] = [
  [
    'Loading containers...',
    <ContainersTable
      selectedContainers={[]}
      onSelectionChange={() => {}}
      containers={[]}
      isLoading
      emptyState="No containers yet"
    />,
  ],
  [
    'Loading images...',
    <ImagesTable
      selectedImages={[]}
      onSelectionChange={() => {}}
      images={[]}
      isLoading
      emptyState="No containers yet"
    />,
  ],
  [
    'Loading networks...',
    <NetworksTable
      selectedNetworks={[]}
      onSelectionChange={() => {}}
      networks={[]}
      isLoading
      emptyState="No containers yet"
    />,
  ],
  [
    'Loading volumes...',
    <VolumesTable
      selectedVolumes={[]}
      onSelectionChange={() => {}}
      volumes={[]}
      sizes={{}}
      users={{}}
      isLoading
      emptyState="No containers yet"
    />,
  ],
];

describe.each(loadingTables)('the table while %s', (label, table) => {
  it('keeps the table layout with a placeholder cell under every column', () => {
    render(table);

    const columns = screen.getAllByRole('columnheader').length;
    const body = screen.getAllByRole('rowgroup')[1];
    const rows = within(body).getAllByRole('row');
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      const cells = within(row).getAllByRole('cell');
      expect(cells).toHaveLength(columns);
      expect(
        cells.every(cell => (cell as HTMLTableCellElement).colSpan === 1)
      ).toBe(true);
    }
  });

  it('tells assistive technology what is loading, and shows no empty state', () => {
    render(table);

    expect(screen.getByRole('status')).toHaveTextContent(label);
    expect(screen.queryByText('No containers yet')).not.toBeInTheDocument();
  });
});
