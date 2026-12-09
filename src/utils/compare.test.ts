import { describe, expect, it } from 'vitest';
import { compareNaturally } from './compare';

describe('compareNaturally', () => {
  it('orders the numbers inside names by their value', () => {
    expect(
      ['service-10', 'service-2', 'service-1'].sort(compareNaturally)
    ).toEqual(['service-1', 'service-2', 'service-10']);
  });

  it('orders image tags by version', () => {
    expect(
      ['nginx:1.27', 'nginx:1.9', 'nginx:1.100'].sort(compareNaturally)
    ).toEqual(['nginx:1.9', 'nginx:1.27', 'nginx:1.100']);
  });
});
