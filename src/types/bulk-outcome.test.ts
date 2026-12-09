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
