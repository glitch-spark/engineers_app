// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  getProfile: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  getSlackStatus: vi.fn(),
  updateSlackPrefs: vi.fn(),
  testSlackDm: vi.fn(),
  getModelPreferences: vi.fn(),
  updateModelPreferences: vi.fn(),
}));
vi.mock('../api/endpoints', () => api);
const auth = vi.hoisted(() => ({
  user: { id: 'u1', name: 'Sam Staff', email: 'sam@example.com', role: 'staff', createdAt: '2026-01-02T10:00:00Z', lastLoginAt: null },
  refreshUser: vi.fn(),
}));
vi.mock('../auth/useAuth', () => ({ useAuth: () => auth }));

import ProfilePage from './Profile';

const stored = { username: 'Sam Staff', email: 'sam@example.com', image: '', birthday: null, phone: '+1 555 0100', isActive: true };

/** Shows the query string, so a test can see the tab the URL names. */
function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

function renderPage(path = '/account') {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[path]}>
        <ProfilePage />
        <Where />
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  api.getProfile.mockResolvedValue({ user: stored });
  api.updateProfile.mockResolvedValue({ message: 'ok', user: stored });
  api.changePassword.mockResolvedValue({ message: 'ok' });
  api.getSlackStatus.mockResolvedValue({ slackConnected: false, slackUserId: null, slackTimezone: 'America/New_York', slackBotConfigured: true });
  api.updateSlackPrefs.mockResolvedValue({ slackConnected: false, slackUserId: null, slackTimezone: 'America/New_York', slackBotConfigured: true });
  api.getModelPreferences.mockResolvedValue({
    tasks: Object.fromEntries(
      ['resume', 'cover_letter', 'screening'].map((task) => [
        task,
        {
          task, default: null, fallback: null, defaultUnavailable: false, fallbackUnavailable: false,
          serverDefaultId: null, defaultId: null, typicalRun: { inputTokens: 6000, outputTokens: 5000 },
          providers: [], models: [],
        },
      ]),
    ),
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Account settings', () => {
  it('labels are in sentence case and fields carry autocomplete tokens', async () => {
    renderPage();
    expect((await screen.findByLabelText('Username')).getAttribute('autocomplete')).toBe('username');
    expect(screen.getByLabelText('Email').getAttribute('autocomplete')).toBe('email');
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Account information' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.getByLabelText('Current password').getAttribute('autocomplete')).toBe('current-password');
    expect(screen.getByLabelText('New password').getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByLabelText('Confirm new password').getAttribute('autocomplete')).toBe('new-password');
  });

  it('a failed load shows Retry instead of a form with blank fields', async () => {
    api.getProfile.mockReset();
    api.getProfile.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ user: stored });
    renderPage();
    expect(await screen.findByText("Couldn't load your account")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit profile' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Edit profile' })).toBeTruthy();
    expect((screen.getByLabelText('Phone') as HTMLInputElement).value).toBe('+1 555 0100');
  });

  it('a password that is too short is explained under the field, without a toast or a request', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Change password' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-pass-1' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'short' } });
    fireEvent.submit(screen.getByLabelText('New password').closest('form')!);
    const field = screen.getByLabelText('New password');
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
    expect(document.activeElement).toBe(field);
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('a broken profile picture falls back to initials, never to a third-party avatar service', async () => {
    api.getProfile.mockResolvedValue({ user: { ...stored, image: 'https://broken.example/me.png' } });
    renderPage();
    const img = await screen.findByAltText('Your profile photo');
    fireEvent.error(img);
    await waitFor(() => expect(screen.queryByAltText('Your profile photo')).toBeNull());
    expect(document.querySelector('img[src*="ui-avatars"]')).toBeNull();
    expect(screen.getAllByText('SS').length).toBeGreaterThan(0);
  });
});

describe('Account settings tabs', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });
  const heading = (name: string) => screen.queryByRole('heading', { name });

  it('has a Profile, a Slack and a Model settings tab, and opens on Profile', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Edit profile' });
    const list = screen.getByRole('tablist', { name: 'Account settings sections' });
    expect(within(list).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Profile', 'Slack', 'Model settings']);
    expect(tab('Profile').getAttribute('aria-selected')).toBe('true');
    expect(tab('Slack').getAttribute('aria-selected')).toBe('false');
    // Avatar and details, change password and account information are all on this tab ...
    expect(screen.getAllByText('SS').length).toBeGreaterThan(0); // the avatar (initials: no photo is set)
    expect(heading('Change password')).toBeTruthy();
    expect(heading('Account information')).toBeTruthy();
    // ... and the other two sections are not shown on it.
    expect(heading('Slack')).toBeNull();
    expect(heading('Model settings')).toBeNull();
  });

  it('shows only the section of the chosen tab and keeps the choice in the URL', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Edit profile' });

    fireEvent.click(tab('Slack'));
    expect(await screen.findByRole('textbox', { name: 'Slack member ID' })).toBeTruthy();
    expect(heading('Slack')).toBeTruthy();
    expect(heading('Account information')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit profile' })).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('?tab=slack');

    fireEvent.click(tab('Model settings'));
    expect(heading('Model settings')).toBeTruthy();
    expect(heading('Slack')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('?tab=models');

    fireEvent.click(tab('Profile'));
    expect(heading('Account information')).toBeTruthy();
    expect(heading('Model settings')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('');
  });

  it('opens on the tab the URL names', async () => {
    renderPage('/account?tab=slack');
    expect(tab('Slack').getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('textbox', { name: 'Slack member ID' })).toBeTruthy();
    expect(heading('Account information')).toBeNull();
  });

  it('opens on Profile when the URL names a tab that does not exist', async () => {
    renderPage('/account?tab=billing');
    expect(await screen.findByRole('button', { name: 'Edit profile' })).toBeTruthy();
    expect(tab('Profile').getAttribute('aria-selected')).toBe('true');
  });

  it('an edit that is not saved yet is still there after visiting another tab', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit profile' }));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'Sam S.' } });

    fireEvent.click(tab('Slack'));
    expect(await screen.findByRole('textbox', { name: 'Slack member ID' })).toBeTruthy();
    fireEvent.click(tab('Profile'));

    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('Sam S.');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('the arrow keys move between the tabs, and only the open tab is in the tab order', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Edit profile' });
    expect(tab('Profile').tabIndex).toBe(0);
    expect(tab('Slack').tabIndex).toBe(-1);

    fireEvent.keyDown(tab('Profile'), { key: 'ArrowRight' });
    expect(tab('Slack').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Slack'), { key: 'End' });
    expect(tab('Model settings').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Model settings'), { key: 'ArrowRight' });
    expect(tab('Profile').getAttribute('aria-selected')).toBe('true'); // wraps around
  });

  it('a profile that fails to load does not take the other tabs with it', async () => {
    api.getProfile.mockReset();
    api.getProfile.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    expect(await screen.findByText("Couldn't load your account")).toBeTruthy();
    expect(tab('Slack')).toBeTruthy();

    fireEvent.click(tab('Slack'));
    expect(await screen.findByRole('textbox', { name: 'Slack member ID' })).toBeTruthy();
    fireEvent.click(tab('Model settings'));
    expect(heading('Model settings')).toBeTruthy();
  });
});
