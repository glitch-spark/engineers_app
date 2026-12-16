// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CallerTeamsPanel from './CallerTeamsPanel';
import { notify } from '../../lib/notify';

const m = vi.hoisted(() => ({
  listCallers: vi.fn(), listCallerTeams: vi.fn(), createCallerTeam: vi.fn(), updateCallerTeam: vi.fn(), updateCaller: vi.fn(),
  getCallerTeamsConnection: vi.fn(), testCallerTeam: vi.fn(),
}));
vi.mock('../../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../../api/endpoints')>('../../api/endpoints')),
  ...m,
}));
vi.mock('../../lib/notify', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/notify')>()),
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const base = { color: 'sky', archived: false, slackUserId: '', teamId: '', teamName: '', kind: 'external' };
const omar = { ...base, _id: 'c1', name: 'Omar', slackUserId: 'U1', teamId: 't1', teamName: "Jamil's group" };
const lee = { ...base, _id: 'c2', name: 'Lee', teamId: 't1', teamName: "Jamil's group" };
const sam = { ...base, _id: 'c3', name: 'Sam' };
const kim = { ...base, _id: 'c4', name: 'Kim', teamId: 't9', teamName: 'Other team' };
const team = { _id: 't1', name: "Jamil's group", managerCallerId: 'c1', channelId: 'C1', reminderChannelId: 'C2', dailyTime: '06:00', timezone: 'America/Chicago', memberIds: ['c1', 'c2'], archived: false };

const renderIt = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><CallerTeamsPanel /></SWRConfig>,
);
const panel = async () => within(await screen.findByRole('dialog'));

beforeEach(() => {
  m.listCallers.mockResolvedValue({ callers: [omar, lee, sam, kim], canManage: true });
  m.listCallerTeams.mockResolvedValue([team]);
  m.getCallerTeamsConnection.mockResolvedValue({ connected: true, workspace: 'Acme' });
  m.updateCaller.mockResolvedValue({});
  m.updateCallerTeam.mockResolvedValue(team);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CallerTeamsPanel', () => {
  it('renders a card with manager, members and the missing Slack ID count', async () => {
    renderIt();
    const card = within(await screen.findByLabelText("Team Jamil's group"));
    expect(await card.findByText('1 missing Slack ID')).toBeTruthy();
    expect(card.getByText('2 callers · daily list 6:00 AM CT')).toBeTruthy();
    expect(card.getByText('Omar · manager')).toBeTruthy();
    expect(card.getByText((_, el) => el?.textContent === 'Lee (no Slack ID)')).toBeTruthy();
    expect(card.getAllByText('not tested')).toHaveLength(2);
    expect(card.getByText('C1')).toBeTruthy();
  });

  it('shows connection state in words, never an environment variable', async () => {
    renderIt();
    expect(await screen.findByText('Connected to Acme')).toBeTruthy();
    cleanup();
    m.getCallerTeamsConnection.mockResolvedValue({ connected: false, workspace: null });
    renderIt();
    expect(await screen.findByText("Slack isn't connected for callers yet. Ask an admin to connect it.")).toBeTruthy();
    expect(screen.queryByText(/SLACK_CALLERS_BOT_TOKEN/)).toBeNull();
  });

  it('has one New team entry point, the same size as the card buttons', async () => {
    renderIt();
    await screen.findByLabelText("Team Jamil's group");
    expect(screen.getAllByRole('button', { name: /New team/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'New team' }).className).toContain('btn-sm');
    expect(screen.getByRole('button', { name: 'Edit team' }).className).toContain('btn-sm');
    expect(screen.getByRole('button', { name: 'Send test post' }).className).toContain('btn-sm');
  });

  it('holds the cards place while the teams load, and a failed load shows Retry', async () => {
    m.listCallerTeams.mockReturnValue(new Promise(() => {}));
    renderIt();
    expect(await screen.findByTestId('caller-teams-loading')).toBeTruthy();
    cleanup();
    m.listCallerTeams.mockRejectedValue(new TypeError('Failed to fetch'));
    renderIt();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load the caller teams");
    m.listCallerTeams.mockResolvedValue([team]);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText("Team Jamil's group")).toBeTruthy();
  });

  it('Send test post shows Sending… and sends one request on a double click', async () => {
    m.testCallerTeam.mockReturnValue(new Promise(() => {}));
    renderIt();
    const send = await screen.findByRole('button', { name: 'Send test post' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(m.testCallerTeam).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Sending…' }).getAttribute('aria-busy')).toBe('true');
  });

  it('creates a team, then assigns the checked members', async () => {
    m.createCallerTeam.mockResolvedValue({ ...team, _id: 't2' });
    m.listCallerTeams.mockResolvedValue([team, { ...team, _id: 't9', name: 'Other team', memberIds: ['c4'] }]);
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'New team' }));
    await screen.findByText('Other team');
    const p = await panel();
    await waitFor(() => expect(p.getByRole('option', { name: 'Sam' })).toBeTruthy());
    fireEvent.change(p.getByLabelText('Team name'), { target: { value: 'Sam group' } });
    fireEvent.change(p.getByLabelText('Manager'), { target: { value: 'c3' } });
    fireEvent.change(p.getByLabelText('Team channel ID'), { target: { value: 'C111' } });
    fireEvent.change(p.getByLabelText('Reminder channel ID'), { target: { value: 'C222' } });
    expect(p.getByText('in Other team')).toBeTruthy();
    fireEvent.click(p.getByRole('checkbox', { name: /Sam/ }));
    fireEvent.click(p.getByRole('checkbox', { name: /Kim/ }));
    fireEvent.click(p.getByRole('button', { name: 'Create team' }));
    await waitFor(() => expect(m.updateCaller).toHaveBeenCalledTimes(2));
    expect(m.createCallerTeam).toHaveBeenCalledWith({ name: 'Sam group', managerCallerId: 'c3', channelId: 'C111', reminderChannelId: 'C222', dailyTime: '06:00', timezone: 'America/Chicago' });
    expect(m.updateCaller).toHaveBeenNthCalledWith(1, 'c3', { teamId: 't2' });
    expect(m.updateCaller).toHaveBeenNthCalledWith(2, 'c4', { teamId: 't2' });
    expect(m.createCallerTeam.mock.invocationCallOrder[0]).toBeLessThan(m.updateCaller.mock.invocationCallOrder[0]);
  });

  it('adds and removes members when editing a team', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const p = await panel();
    expect((p.getByRole('checkbox', { name: /Omar/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(p.getByRole('checkbox', { name: /Lee/ }));
    fireEvent.click(p.getByRole('checkbox', { name: /Sam/ }));
    fireEvent.click(p.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(m.updateCaller).toHaveBeenCalledTimes(2));
    expect(m.updateCallerTeam).toHaveBeenCalledWith('t1', expect.objectContaining({ name: "Jamil's group" }));
    expect(m.updateCaller).toHaveBeenCalledWith('c2', { teamId: '' });
    expect(m.updateCaller).toHaveBeenCalledWith('c3', { teamId: 't1' });
  });

  it('notifies on a partial failure and still revalidates', async () => {
    const onChanged = vi.fn();
    m.updateCaller.mockRejectedValue(new Error('boom'));
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><CallerTeamsPanel onChanged={onChanged} /></SWRConfig>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const p = await panel();
    fireEvent.click(p.getByRole('checkbox', { name: /Sam/ }));
    fireEvent.click(p.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(notify.error).toHaveBeenCalled();
  });

  it('archives only after a confirmation dialog, which stays busy until it is done', async () => {
    let done: (v: unknown) => void = () => {};
    m.updateCallerTeam.mockReturnValue(new Promise((resolve) => { done = resolve; }));
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const p = await panel();
    fireEvent.click(p.getByRole('button', { name: 'Archive team' }));
    expect(m.updateCallerTeam).not.toHaveBeenCalled();
    const question = await screen.findByRole('dialog', { name: "Archive Jamil's group?" });
    expect(question.textContent).toContain('Its callers become individual callers.');
    const confirm = within(question).getByRole('button', { name: 'Archive team' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(m.updateCallerTeam).toHaveBeenCalledTimes(1);
    expect(m.updateCallerTeam).toHaveBeenCalledWith('t1', { archived: true });
    expect(within(question).getByRole('button', { name: 'Archiving team…' })).toBeTruthy();
    done(team);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: "Edit Jamil's group" })).toBeNull());
  });

  it('shows each channel result of Send test post on the card', async () => {
    m.testCallerTeam.mockResolvedValue({ channel: { ok: true, error: null }, reminderChannel: { ok: false, error: 'channel_not_found' } });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Send test post' }));
    expect(await screen.findByText('works')).toBeTruthy();
    expect(screen.getByText('Channel not found: check the channel ID')).toBeTruthy();
    expect(screen.queryByText('channel_not_found')).toBeNull();
    expect(screen.getByText(/^Tested /)).toBeTruthy();
  });

  it('asks before discarding edits, and not when nothing changed', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    let p = await panel();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    p = await panel();
    fireEvent.click(p.getByRole('checkbox', { name: /Sam/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    const question = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: "Edit Jamil's group" })).toBeTruthy();
  });

  it('ignores Escape while saving', async () => {
    m.updateCallerTeam.mockReturnValue(new Promise(() => {}));
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const p = await panel();
    fireEvent.click(p.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(m.updateCallerTeam).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeNull();
  });

  it('does not label a caller on an archived team as being in it', async () => {
    m.listCallerTeams.mockResolvedValue([team, { ...team, _id: 't9', name: 'Other team', archived: true }]);
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const p = await panel();
    expect(p.queryByText('in Other team')).toBeNull();
    expect(p.getAllByText('no Slack ID')).toHaveLength(3);
  });
});
