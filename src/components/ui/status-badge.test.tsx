import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it('shows the label next to a dot in the colour of its state', () => {
    const { container } = render(
      <StatusBadge tone="paused">Paused</StatusBadge>
    );

    expect(screen.getByText('Paused')).toBeVisible();
    const dots = container.querySelector('[data-tone]');
    expect(dots).toHaveAttribute('data-tone', 'paused');
    expect(dots).toHaveAttribute('aria-hidden', 'true');
    expect(dots?.children).toHaveLength(1);
    expect(dots?.firstElementChild).toHaveClass('bg-status-paused');
  });

  it('adds a second dot for the other state of a mixed group', () => {
    const { container } = render(
      <StatusBadge tone="running" mixedWith="error" title="2 running, 1 dead">
        2/3 running
      </StatusBadge>
    );

    const dots = container.querySelector('[data-tone]');
    expect(dots).toHaveAttribute('data-mixed-with', 'error');
    expect([...(dots?.children ?? [])].map(dot => dot.className)).toEqual([
      expect.stringContaining('bg-status-running'),
      expect.stringContaining('bg-status-error'),
    ]);
    expect(screen.getByTitle('2 running, 1 dead')).toHaveTextContent(
      '2/3 running'
    );
  });

  it('cuts a label short instead of running into the next column', () => {
    render(<StatusBadge tone="running">12/14 running</StatusBadge>);

    expect(screen.getByText('12/14 running')).toHaveClass('truncate');
  });
});
