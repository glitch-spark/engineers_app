// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SWRConfig, useSWRConfig } from 'swr';
import CallersDirectory from './CallersDirectory';
import { callerPickerOptions } from '../../lib/useCallers';
import { notify } from '../../lib/notify';

const m = vi.hoisted(() => ({
  listCallers: vi.fn(), getCallerOverview: vi.fn(), updateCaller: vi.fn(),
  listCallerTeams: vi.fn(), getCallerTeamsConnection: vi.fn(), setCallerLogin: vi.fn(),
}));
vi.mock('../../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../../api/endpoints')>('../../api/endpoints')),
  ...m,
}));
vi.mock('../../lib/notify', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/notify')>()),
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const base = { color: 'sky', archived: false, slackUserId: '', teamId: '', teamName: '' };
const ana = { ...base, _id: 'u1', kind: 'user', name: 'Ana Platform' };
const omar = { ...base, _id: 'c1', kind: 'external', name: 'Omar' };
const lee = { ...base, _id: 'c2', kind: 'external', name: 'Lee', teamId: 't1', teamName: "Jamil's group" };
const team = { _id: 't1', name: "Jamil's group", managerCallerId: 'c1', channelId: 'C1', reminderChannelId: 'C2', dailyTime: '06:00', timezone: 'America/Chicago', memberIds: ['c2'], archived: false };

function Where() { return <div data-testid="where">{useLocation().pathname}</div>; }
const renderIt = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter><CallersDirectory /><Where /></MemoryRouter>
  </SWRConfig>,
);

beforeEach(() => {
  m.listCallers.mockResolvedValue({ callers: [ana, omar, lee], canManage: true });
  m.getCallerOverview.mockResolvedValue({});
  m.listCallerTeams.mockResolvedValue([team]);
  m.getCallerTeamsConnection.mockResolvedValue({ connected: true, workspace: 'Acme' });
  m.updateCaller.mockResolvedValue(omar);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CallersDirectory', () => {
  it('a failed round-count load says so with Retry instead of showing dashes', async () => {
    m.getCallerOverview.mockRejectedValueOnce(new Error('boom'));
    renderIt();
    expect(await screen.findByText(/Couldn't load the round counts/)).toBeTruthy();
    m.getCallerOverview.mockResolvedValue({});
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load the round counts/)).toBeNull());
  });

  it('does not list platform users (People in the app)', async () => {
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    expect(screen.queryByText('Ana Platform')).toBeNull();
    expect(screen.queryByText('People in the app')).toBeNull();
  });

  it('groups rows by team with Individual callers last, and marks the manager', async () => {
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    const heads = screen.getAllByRole('columnheader', { name: /·/ }).map((h) => h.textContent);
    expect(heads).toEqual(["Jamil's group · 1", 'Individual callers · 1']);
    const lee = screen.getByRole('link', { name: 'Lee' }).closest('tr')!;
    expect(lee.compareDocumentPosition(screen.getByRole('link', { name: 'Omar' }).closest('tr')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    m.listCallers.mockResolvedValue({ callers: [omar, { ...lee, teamId: 't1' }, { ...omar, _id: 'c3', name: 'Mo', teamId: 't1', teamName: "Jamil's group" }], canManage: true });
    m.listCallerTeams.mockResolvedValue([{ ...team, managerCallerId: 'c3', memberIds: ['c2', 'c3'] }]);
    renderIt();
    await waitFor(() => expect(within(screen.getByRole('link', { name: 'Mo' }).closest('tr')!).getByText('Manager')).toBeTruthy());
  });

  it('shows Slack chip states: linked, add for team member, dash for individual', async () => {
    m.listCallers.mockResolvedValue({
      callers: [omar, lee, { ...omar, _id: 'c4', name: 'Zed', slackUserId: 'U9' }, { ...lee, _id: 'c5', name: 'Kim', slackUserId: 'U8' }],
      canManage: true,
    });
    renderIt();
    await screen.findAllByRole('button', { name: /\+ Team|group/ });
    await screen.findAllByRole('columnheader', { name: /·/ });
    const row = async (n: string) => (await screen.findByRole('link', { name: n })).closest('tr')!;
    expect(within(await row('Lee')).getByRole('button', { name: 'Add Slack ID' })).toBeTruthy();
    expect(within(await row('Omar')).queryByRole('button', { name: /Slack|Linked/ })).toBeNull();
    expect(within(await row('Zed')).getByRole('button', { name: 'Linked' }).getAttribute('title')).toBe('U9');
    expect(within(await row('Kim')).getByRole('button', { name: 'Linked' })).toBeTruthy();
    expect(within(await row('Omar')).getByRole('button', { name: /\+ Team/ })).toBeTruthy();
  });

  it('opens the caller panel with Slack focused from the Add Slack ID chip', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Add Slack ID' }));
    const input = await screen.findByLabelText('Slack member ID');
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it('opens the caller panel with Team focused from a Team chip', async () => {
    renderIt();
    const chip = await within((await screen.findByRole('link', { name: 'Omar' })).closest('tr')!).getByRole('button', { name: '+ Team' });
    fireEvent.click(chip);
    const sel = await screen.findByLabelText('Team');
    await waitFor(() => expect(document.activeElement).toBe(sel));
  });

  it('saves a caller Slack ID and team', async () => {
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Omar' }));
    fireEvent.click(await screen.findByText('Edit'));
    fireEvent.change(screen.getByLabelText('Slack member ID'), { target: { value: 'U07Q3KD2M9A' } });
    const sel = screen.getByLabelText('Team') as HTMLSelectElement;
    await waitFor(() => expect(sel.querySelector('option[value="t1"]')).toBeTruthy());
    fireEvent.change(sel, { target: { value: 't1' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).find((b) => b.getAttribute('form') === 'caller-edit-form')!);
    await waitFor(() => expect(m.updateCaller).toHaveBeenCalledWith('c1', expect.objectContaining({ slackUserId: 'U07Q3KD2M9A', teamId: 't1' })));
  });

  it('does not resend an unchanged (possibly archived) team when saving other fields', async () => {
    m.listCallers.mockResolvedValue({ callers: [lee], canManage: true });
    m.listCallerTeams.mockResolvedValue([{ ...team, archived: true }]);
    renderIt();
    await screen.findByRole('link', { name: 'Lee' });
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Lee' }));
    fireEvent.click(await screen.findByText('Edit'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lee B' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).find((b) => b.getAttribute('form') === 'caller-edit-form')!);
    await waitFor(() => expect(m.updateCaller).toHaveBeenCalled());
    const body = m.updateCaller.mock.calls[0][1];
    expect(body).not.toHaveProperty('teamId');
    expect(body).not.toHaveProperty('slackUserId');
  });

  it('refetches teams after a caller is saved so member chips update', async () => {
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    const before = m.listCallerTeams.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Omar' }));
    fireEvent.click(await screen.findByText('Edit'));
    fireEvent.change(screen.getByLabelText('Slack member ID'), { target: { value: 'U07Q3KD2M9A' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).find((b) => b.getAttribute('form') === 'caller-edit-form')!);
    await waitFor(() => expect(m.listCallerTeams.mock.calls.length).toBeGreaterThan(before));
  });

  it('a failed callers load shows the error with Retry, not "No external callers yet"', async () => {
    m.listCallers.mockRejectedValue(new TypeError('Failed to fetch'));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <MemoryRouter><CallersDirectory /></MemoryRouter>
      </SWRConfig>,
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load the callers");
    expect(screen.queryByText(/No external callers/)).toBeNull();
    m.listCallers.mockResolvedValue({ callers: [ana, omar, lee], canManage: true });
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Omar' })).toBeTruthy();
  });

  it('holds the Caller teams place while the callers load, so the table does not jump', async () => {
    m.listCallers.mockReturnValue(new Promise(() => {}));
    renderIt();
    expect(await screen.findByTestId('caller-teams-loading')).toBeTruthy();
  });

  it('Archive runs once: the row shows it is busy and the menu item cannot be picked again', async () => {
    m.updateCaller.mockReturnValue(new Promise(() => {}));
    renderIt();
    await openMenu('Omar', 'Archive');
    await waitFor(() => expect(m.updateCaller).toHaveBeenCalledWith('c1', { archived: true }));
    const row = screen.getByRole('link', { name: 'Omar' }).closest('tr')!;
    expect(within(row).getByRole('status').textContent).toContain('Archiving');
    fireEvent.click(within(row).getByRole('button', { name: 'Actions for Omar' }));
    const item = await screen.findByRole('menuitem', { name: /Archive/ });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(item);
    expect(m.updateCaller).toHaveBeenCalledTimes(1);
  });

  it('hides team UI and requests without canManage', async () => {
    m.listCallers.mockResolvedValue({ callers: [ana, omar, lee], canManage: false });
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    expect(screen.queryByText('Slack')).toBeNull();
    expect(screen.queryByText('Caller teams')).toBeNull();
    expect(screen.queryByRole('button', { name: /\+ Team/ })).toBeNull();
    expect(screen.queryByText(/Individual callers/)).toBeNull();
    expect(m.listCallerTeams).not.toHaveBeenCalled();
    expect(m.getCallerTeamsConnection).not.toHaveBeenCalled();
  });
});

const withLogin = (c: object, state: string) => ({ ...c, login: { state, lastLoginAt: null } });
const openMenu = async (name: string, item: string) => {
  await screen.findByRole('link', { name });
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  fireEvent.click(await screen.findByText(item));
};
const confirmBtn = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });

describe('CallersDirectory app login', () => {
  beforeEach(() => { m.setCallerLogin.mockResolvedValue(omar); });

  it('shows the App login column and a chip per state for managers', async () => {
    m.listCallers.mockResolvedValue({
      callers: [withLogin(omar, 'none'), withLogin(lee, 'temporary'), withLogin({ ...omar, _id: 'c4', name: 'Zed' }, 'active'), withLogin({ ...lee, _id: 'c5', name: 'Kim' }, 'closed')],
      canManage: true,
    });
    renderIt();
    await screen.findByRole('columnheader', { name: 'App login' });
    const row = (n: string) => screen.getByRole('link', { name: n }).closest('tr')!;
    expect(within(row('Omar')).getByText('No login')).toBeTruthy();
    expect(within(row('Lee')).getByText('Temporary password')).toBeTruthy();
    expect(within(row('Zed')).getByText('Active')).toBeTruthy();
    expect(within(row('Kim')).getByText('Closed')).toBeTruthy();
  });

  it('hides the column and login actions when the server sends no login (older backend)', async () => {
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    expect(screen.queryByRole('columnheader', { name: 'App login' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Omar' }));
    await screen.findByText('Edit');
    expect(screen.queryByText('Create login')).toBeNull();
  });

  it('hides login state from non-managers', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'active'), withLogin(lee, 'none')], canManage: false });
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    expect(screen.queryByRole('columnheader', { name: 'App login' })).toBeNull();
    expect(screen.queryByText('Active')).toBeNull();
  });

  it('creates a login with the default password', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Create login');
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('123456');
    const before = m.listCallers.mock.calls.length;
    fireEvent.click(confirmBtn('Create login'));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c1', { action: 'set', password: '123456' }));
    await waitFor(() => expect(m.listCallers.mock.calls.length).toBeGreaterThan(before));
    expect(notify.success).toHaveBeenCalledWith('Login created for Omar');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens the dialog from the chip', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'No login. Create login for Omar' }));
    expect(screen.getByRole('dialog').textContent).toContain('Create a login for Omar');
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('names what the chip does, and links the hint to the input', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'active')], canManage: true });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Active. Reset password for Omar' }));
    const input = screen.getByLabelText('Password');
    const text = (input.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(text).toContain('6 characters or more.');
  });

  it('mentions the app login column in the table caption only when shown', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await screen.findByRole('columnheader', { name: 'App login' });
    expect(document.querySelector('caption')!.textContent).toContain('app login');
    cleanup();
    m.listCallers.mockResolvedValue({ callers: [omar], canManage: true });
    renderIt();
    await screen.findByRole('link', { name: 'Omar' });
    expect(document.querySelector('caption')!.textContent).not.toContain('app login');
  });

  it('shows the sign-out line when resetting', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(lee, 'active')], canManage: true });
    renderIt();
    await openMenu('Lee', 'Reset password');
    const d = screen.getByRole('dialog').textContent!;
    expect(d).toContain('Resetting signs them out of the desktop app.');
    expect(d).not.toContain('Resetting reopens it');
    expect(confirmBtn('Reset password')).toBeTruthy();
  });

  it('says a reset reopens a closed login, and the closed chip is not a button', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(lee, 'closed')], canManage: true });
    renderIt();
    await screen.findByText('Closed');
    expect(screen.queryByRole('button', { name: /Closed/ })).toBeNull();
    fireEvent.click(screen.getByText('Closed'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await openMenu('Lee', 'Reset password');
    const d = screen.getByRole('dialog').textContent!;
    expect(d).toContain("Reset Lee's password and reopen the login");
    expect(d).toContain('Their login is closed. Resetting reopens it.');
    expect(d).toContain('Resetting signs them out of the desktop app.');
    fireEvent.click(confirmBtn('Reset and reopen'));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c2', { action: 'set', password: '123456' }));
    expect(notify.success).toHaveBeenCalledWith('Password reset and login reopened for Lee');
  });

  it('titles the chip for an archived caller and keeps it out of green', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin({ ...omar, archived: true }, 'active')], canManage: true });
    renderIt();
    fireEvent.click(await screen.findByLabelText(/Show archived/));
    const chip = await screen.findByRole('button', { name: /Active/ });
    expect(chip.getAttribute('title')).toMatch(/Archived: cannot sign in\.$/);
    expect(chip.className).not.toContain('badge-success');
  });

  it('trims the typed password and blocks a short one after trimming', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(lee, 'temporary')], canManage: true });
    renderIt();
    await openMenu('Lee', 'Reset password');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'abc12 ' } });
    expect((confirmBtn('Reset password') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '  abc123  ' } });
    fireEvent.click(confirmBtn('Reset password'));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c2', { action: 'set', password: 'abc123' }));
  });

  it('shows the current name when the caller is renamed while the dialog is open', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    let refresh: () => Promise<unknown> = async () => {};
    function Grab() { const { mutate } = useSWRConfig(); refresh = () => mutate(['callers']); return null; }
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <MemoryRouter><CallersDirectory /><Grab /></MemoryRouter>
      </SWRConfig>,
    );
    await openMenu('Omar', 'Create login');
    expect(screen.getByRole('dialog').textContent).toContain('Create a login for Omar');
    m.listCallers.mockResolvedValue({ callers: [withLogin({ ...omar, name: 'Omar B' }, 'none')], canManage: true });
    await act(async () => { await refresh(); });
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('Create a login for Omar B'));
    expect(screen.getByRole('dialog').textContent).toContain('the name Omar B');
  });

  it('ignores Cancel and Escape while a request is running', async () => {
    m.setCallerLogin.mockReturnValue(new Promise(() => {}));
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Create login');
    fireEvent.click(confirmBtn('Create login'));
    const cancel = confirmBtn('Cancel') as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows the server message and still refreshes when close or reopen fails', async () => {
    m.setCallerLogin.mockRejectedValue(new Error('boom'));
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'active')], canManage: true });
    renderIt();
    let before = m.listCallers.mock.calls.length;
    await openMenu('Omar', 'Close login');
    // Closing asks first; a failure stays in the question with the server's message.
    const question = await screen.findByRole('dialog', { name: "Close Omar's login?" });
    fireEvent.click(within(question).getByRole('button', { name: 'Close login' }));
    expect((await within(question).findByRole('alert')).textContent).toBe('boom');
    await waitFor(() => expect(m.listCallers.mock.calls.length).toBeGreaterThan(before));
    cleanup();
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'closed')], canManage: true });
    renderIt();
    before = m.listCallers.mock.calls.length;
    await openMenu('Omar', 'Reopen login');
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith(expect.any(Error), 'Failed to reopen the login'));
    await waitFor(() => expect(m.listCallers.mock.calls.length).toBeGreaterThan(before));
  });

  it('resets a password with a typed one', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(lee, 'temporary')], canManage: true });
    renderIt();
    await openMenu('Lee', 'Reset password');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'new-pass-9' } });
    fireEvent.click(confirmBtn('Reset password'));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c2', { action: 'set', password: 'new-pass-9' }));
    expect(notify.success).toHaveBeenCalledWith('Password reset for Lee');
  });

  it('keeps the dialog open and shows the server message on a rejected password', async () => {
    m.setCallerLogin.mockRejectedValue(new Error('Password must be 6 to 72 characters.'));
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Create login');
    fireEvent.click(confirmBtn('Create login'));
    expect((await screen.findByRole('alert')).textContent).toBe('Password must be 6 to 72 characters.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('sends one request for a double click', async () => {
    m.setCallerLogin.mockReturnValue(new Promise(() => {}));
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Create login');
    const btn = confirmBtn('Create login');
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(m.setCallerLogin).toHaveBeenCalledTimes(1);
  });

  it('closes (after asking) and reopens a login from the row menu', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'active')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Close login');
    const question = await screen.findByRole('dialog', { name: "Close Omar's login?" });
    expect(m.setCallerLogin).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Close login' }));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c1', { action: 'close' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Omar is signed out and can no longer sign in'));
    cleanup();
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'closed')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Reopen login');
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c1', { action: 'reopen' }));
    expect(notify.success).toHaveBeenCalledWith('Omar can sign in again');
  });

  it('offers login actions on an archived caller', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin({ ...omar, archived: true }, 'active')], canManage: true });
    renderIt();
    fireEvent.click(await screen.findByLabelText(/Show archived/));
    await openMenu('Omar', 'Close login');
    fireEvent.click(within(await screen.findByRole('dialog', { name: "Close Omar's login?" })).getByRole('button', { name: 'Close login' }));
    await waitFor(() => expect(m.setCallerLogin).toHaveBeenCalledWith('c1', { action: 'close' }));
  });

  it('disables the confirm button for a password under 6 characters', async () => {
    m.listCallers.mockResolvedValue({ callers: [withLogin(omar, 'none')], canManage: true });
    renderIt();
    await openMenu('Omar', 'Create login');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '12345' } });
    expect((confirmBtn('Create login') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '123456' } });
    expect((confirmBtn('Create login') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('caller picker', () => {
  it('tags team members in the caller picker', () => {
    const opts = callerPickerOptions({ people: [], external: [omar as never, { ...lee, name: 'Omar' } as never] });
    expect(opts.map((o) => o.label)).toContain("Omar · Jamil's group");
  });
});
