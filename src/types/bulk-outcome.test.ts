import { describe, expect, it } from 'vitest';
import { describeFailures, distinctReasons } from './bulk-outcome';

describe('describeFailures', () => {
  it('names the items behind each reason in the order they first failed', () => {
    const failed = [
      { id: 'a', error: 'x' },
      { id: 'b', error: 'y' },
      { id: 'c', error: 'x' },
    ];

    expect(describeFailures(failed, id => id.toUpperCase())).toEqual([
      'A, C: x',
      'B: y',
    ]);
  });

  it('names the first five items of a long list so the reason stays in view', () => {
    const failed = Array.from({ length: 59 }, (_, index) => ({
      id: `web-${index + 1}`,
      error: 'x',
    }));

    expect(describeFailures(failed, id => id)).toEqual([
      'web-1, web-2, web-3, web-4, web-5 and 54 more: x',
    ]);
    expect(describeFailures(failed.slice(0, 5), id => id)).toEqual([
      'web-1, web-2, web-3, web-4, web-5: x',
    ]);
  });
});

describe('distinctReasons', () => {
  it('lists each reason once in the order it first failed', () => {
    const failed = [
      { id: 'a', error: 'x' },
      { id: 'b', error: 'y' },
      { id: 'c', error: 'x' },
    ];

    expect(distinctReasons(failed)).toEqual(['x', 'y']);
  });
});
