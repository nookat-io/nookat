import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import SettingsPage from './SettingsPage';

vi.mock('../hooks/use-analytics', () => ({ usePageAnalytics: () => {} }));
vi.mock('../components/settings/general-settings', () => ({
  GeneralSettings: () => <p>General settings</p>,
}));
vi.mock('../components/settings/engine-settings', () => ({
  EngineSettings: () => <p>Engine settings</p>,
}));

function CurrentSearch() {
  return <output aria-label="search">{useLocation().search}</output>;
}

function renderSettingsAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SettingsPage />
      <CurrentSearch />
    </MemoryRouter>
  );
}

describe('SettingsPage', () => {
  it('opens on the General tab', () => {
    renderSettingsAt('/settings');

    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByText('General settings')).toBeInTheDocument();
  });

  it('opens on the tab a link asks for', () => {
    renderSettingsAt('/settings?tab=engine');

    expect(screen.getByRole('tab', { name: 'Engine' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByText('Engine settings')).toBeInTheDocument();
  });

  it('falls back to General for a tab it does not have', () => {
    renderSettingsAt('/settings?tab=nope');

    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('keeps the chosen tab in the address', async () => {
    const user = userEvent.setup();
    renderSettingsAt('/settings');

    await user.click(screen.getByRole('tab', { name: 'Engine' }));

    expect(screen.getByText('Engine settings')).toBeInTheDocument();
    expect(screen.getByLabelText('search')).toHaveTextContent('?tab=engine');
  });
});
