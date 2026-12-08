import { render, screen } from '@testing-library/react';
import { Layers } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { Callout } from './callout';

describe('Callout', () => {
  it.each([
    ['info', 'Note'],
    ['success', 'Success'],
    ['warning', 'Warning'],
    ['danger', 'Error'],
  ] as const)(
    'announces a %s callout as %s, since its colour and icon are not read out',
    (tone, label) => {
      render(
        <div role="note">
          <Callout tone={tone}>
            Images built here have to be built again.
          </Callout>
        </div>
      );

      expect(screen.getByRole('note')).toHaveTextContent(
        `${label}: Images built here have to be built again.`
      );
    }
  );

  it('shows a title above the message', () => {
    render(
      <Callout tone="warning" title="Rosetta is off">
        amd64 images run under QEMU emulation.
      </Callout>
    );

    expect(screen.getByText('Rosetta is off')).toHaveClass('text-warning');
    expect(
      screen.getByText('amd64 images run under QEMU emulation.')
    ).not.toHaveClass('text-warning');
  });

  it('draws the icon it is given instead of the one for its tone', () => {
    const { container } = render(
      <Callout tone="info" icon={Layers} title="Colima is a second engine" />
    );

    expect(container.querySelector('svg')).toHaveClass('lucide-layers');
  });
});
