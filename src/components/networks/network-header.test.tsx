import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NetworkHeader } from './network-header';
import { Network } from './network-types';

const network = (name: string): Network => ({
  id: `${name}-id`,
  name,
  driver: 'bridge',
  scope: 'local',
  in_use: false,
  internal: false,
  ipam: {},
});

function renderHeader(networks: Network[]) {
  render(
    <NetworkHeader
      selectedNetworks={[]}
      networks={networks}
      onSelectionChange={() => {}}
    />
  );
  return screen.getByText(/^Manage your networks/).textContent;
}

describe('NetworkHeader', () => {
  it('counts the networks it lists', () => {
    expect(renderHeader([network('bridge'), network('backend')])).toBe(
      'Manage your networks and container connectivity - 2 networks found'
    );
  });

  it('says one network, not one networks', () => {
    expect(renderHeader([network('bridge')])).toBe(
      'Manage your networks and container connectivity - 1 network found'
    );
  });

  it('claims no count while there is nothing listed yet, like the other pages', () => {
    expect(renderHeader([])).toBe(
      'Manage your networks and container connectivity'
    );
  });
});
