import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RelativeTime } from './relative-time';

describe('RelativeTime', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows how long ago, truncates in a narrow column and names the exact time on hover', () => {
    vi.useFakeTimers({ now: new Date('2026-12-08T12:00:00Z') });
    const created = new Date('2026-12-08T11:59:40Z');

    render(<RelativeTime date={created} />);

    const time = screen.getByText('less than a minute ago');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', '2026-12-08T11:59:40.000Z');
    expect(time).toHaveAttribute('title', created.toLocaleString());
    expect(time).toHaveClass('truncate');
  });
});
