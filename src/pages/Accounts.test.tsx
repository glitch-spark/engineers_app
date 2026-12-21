// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  getProfileMetrics: vi.fn(),
  getMetricsBenchmark: vi.fn(),
  lookupUsers: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock('../api/endpoints', () => api);
const auth = vi.hoisted(() => ({ user: { id: 'u1', role: 'user' } }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));

import AccountsPage from './Accounts';

const seen: { search: string; pathname: string; state: unknown } = { search: '', pathname: '', state: null };
function Probe() {
  Object.assign(seen, useLocation());
  return null;
}

function renderPage(initial: string) {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[initial]}>
        <AccountsPage />
        <Probe />
        <Toaster />
      </MemoryRouter>
    </SWRConfig>,
  );
}

const pagination = { page: 1, limit: 500, total: 0, totalPages: 0, hasNext: false, hasPrev: false };

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); // the toaster asks
  auth.user = { id: 'u1', role: 'user' };
  localStorage.clear();
  api.listAccounts.mockResolvedValue({ accounts: [], pagination });
  api.getProfileMetrics.mockResolvedValue({ start: '2026-01-01', end: '2026-01-02', weeks: 'all', rows: [] });
  api.getMetricsBenchmark.mockResolvedValue({});
  api.lookupUsers.mockResolvedValue({ users: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Profiles header', () => {
  it('links to Shared prompts (the global prompts every profile inherits)', async () => {
    renderPage('/accounts');
    expect((await screen.findByRole('link', { name: 'Shared prompts' })).getAttribute('href')).toBe('/accounts/shared-prompts');
  });
});

describe('Profiles list filters in the URL', () => {
  it('asks for the last 30 days and every active profile by default', async () => {
    renderPage('/accounts');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 500, search: '', status: 'active' });
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith({ from: expect.any(String), to: expect.any(String) }));
    expect(screen.getByPlaceholderText('Search profiles…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('reads the filters from the URL', async () => {
    renderPage('/accounts?status=archived&region=Asia&q=ann&range=custom&from=2026-01-01&to=2026-01-09');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts).toHaveBeenCalledWith({
      page: 1, limit: 500, search: 'ann', status: 'archived', region: 'Asia',
    });
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
  });

  it('a bad range in the URL asks for no metrics, shows the bar\'s error and does not crash', async () => {
    renderPage('/accounts?range=custom&from=2026-02-31&to=2026-03-01');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(screen.getByRole('alert').textContent).toBe('Pick both dates.');
    expect(api.getProfileMetrics).not.toHaveBeenCalled();
    expect(api.getMetricsBenchmark).not.toHaveBeenCalled();
  });

  it('All time is still a choice', async () => {
    renderPage('/accounts?range=all_time');
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith({ weeks: 'all' }));
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 500, search: '', status: 'active' });
  });
});

describe('the range this page used to keep in localStorage', () => {
  it('moves to the URL once, is deleted, and the first request already uses it', async () => {
    localStorage.setItem('profiles.range', JSON.stringify({ preset: 'prev_week', from: '', to: '' }));
    renderPage('/accounts');
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalled());
    expect(api.getProfileMetrics).toHaveBeenCalledTimes(1);
    expect(api.getProfileMetrics.mock.calls[0][0]).not.toEqual({ weeks: 'all' });
    expect(api.getProfileMetrics.mock.calls[0][0]).toHaveProperty('from');
    expect(seen.search).toBe('?range=last_week');
    expect(localStorage.getItem('profiles.range')).toBeNull();
  });

  it('is dropped without changing a URL that already has a range', async () => {
    localStorage.setItem('profiles.range', JSON.stringify({ preset: 'this_year', from: '', to: '' }));
    renderPage('/accounts?range=last_month');
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalled());
    expect(seen.search).toBe('?range=last_month');
    expect(localStorage.getItem('profiles.range')).toBeNull();
  });

  it('survives storage that throws', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      renderPage('/accounts');
      await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalled());
    } finally {
      spy.mockRestore();
    }
  });
});

describe("an admin's User filter: the first team member A–Z by default", () => {
  beforeEach(() => {
    auth.user = { id: 'adm', role: 'admin' };
    api.lookupUsers.mockImplementation(async (p?: { excludeRole?: string }) => {
      const team = [{ _id: 't2', name: 'Zoe' }, { _id: 't1', name: 'ben' }];
      return { users: p?.excludeRole === 'admin' ? team : [{ _id: 'adm', name: 'Admin' }, ...team] };
    });
  });
  const userSelect = () => screen.getByLabelText('User') as HTMLSelectElement;

  it("asks only for the first team member's profiles, never everyone's first", async () => {
    renderPage('/accounts');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts.mock.calls.every(([p]) => p.userId === 't1')).toBe(true);
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalled());
    expect(api.getProfileMetrics.mock.calls.every(([p]) => p.userId === 't1')).toBe(true);
    await waitFor(() => expect(userSelect().selectedOptions[0]?.text).toBe('ben'));
    expect(seen.search).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('All users is written to the URL, survives a reload, and Clear goes back to the default', async () => {
    renderPage('/accounts?user=all');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts.mock.calls.every(([p]) => !('userId' in p))).toBe(true);
    await waitFor(() => expect(userSelect().selectedOptions[0]?.text).toBe('All users'));
    screen.getByRole('button', { name: 'Clear' }).click();
    await waitFor(() => expect(seen.search).toBe(''));
    await waitFor(() => expect(api.listAccounts.mock.calls.at(-1)?.[0]).toMatchObject({ userId: 't1' }));
  });

  it('staff ask for their own without a user, whatever the team', async () => {
    auth.user = { id: 'u1', role: 'user' };
    renderPage('/accounts');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 500, search: '', status: 'active' });
    expect(screen.queryByLabelText('User')).toBeNull();
  });
});

const profile = (n: number, extra: Record<string, unknown> = {}) => ({
  _id: `a${n}`, name: `Profile ${n}`, createdBy: 'u1', createdAt: '2026-01-01T00:00:00', region: 'US', ...extra,
});
const metricsRow = (n: number, bids: number, extra: Record<string, unknown> = {}) => ({
  accountId: `a${n}`, spanWeeks: 4, bids, selfBids: bids, bidderBids: 0, bidsPerWeek: bids / 4,
  interviews: 0, selfInterviews: 0, callerInterviews: 0, interviewsPerWeek: 0, interviewsPerBid: 0,
  lastApply: null, firstApply: null, rounds: null, tailorScore: null, matchScore: null, ...extra,
});
const flag = (n: number, extra: Record<string, unknown> = {}) => ({
  accountId: `a${n}`, name: `Profile ${n}`, bids: 100, tailored: 5, tailorScore: { avg: 74, n: 5 }, idleDays: 15, ...extra,
});
const listOf = (...accounts: unknown[]) => api.listAccounts.mockImplementation(async (p: { status: string }) => ({
  accounts: accounts.filter((a) => !!(a as { archived?: boolean }).archived === (p.status === 'archived')), pagination,
}));
const metricsOf = (rows: unknown[], alerts: unknown) =>
  api.getProfileMetrics.mockResolvedValue({ start: '2026-01-01', end: '2026-01-31', weeks: null, rows, alerts });
const noAlerts = { asOf: '2026-01-31', noInterviews: [], noApplies: [], allTailorScore: 75 };
const names = () => screen.getAllByRole('link').map((l) => l.textContent).filter((t) => t?.startsWith('Profile '));
const rowOf = (n: number) => screen.getByRole('link', { name: `Profile ${n}` }).closest('tr')!;

describe('the Profiles list while it loads, fails or is empty', () => {
  it('a failed load shows the error with Retry, not "No profiles"', async () => {
    api.listAccounts.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ accounts: [profile(1)], pagination });
    renderPage('/accounts');
    expect(await screen.findByText("Couldn't load profiles")).toBeTruthy();
    expect(screen.queryByText(/No profiles/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Profile 1')).toBeTruthy();
    expect(screen.queryByText("Couldn't load profiles")).toBeNull();
  });

  it('says how to get profiles when there are none, with a New profile action', async () => {
    renderPage('/accounts');
    expect(await screen.findByText('No profiles yet')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'New profile' }).length).toBeGreaterThan(0);
  });
});

describe('the Generate checkbox (saves on change)', () => {
  it('shows the new value at once, is disabled while it saves, and sends one request', async () => {
    let shown = true;
    api.listAccounts.mockImplementation(async () => ({
      accounts: [profile(1, { showInGenerate: shown })], pagination,
    }));
    let release: () => void = () => {};
    api.updateAccount.mockImplementation((_id: string, body: { showInGenerate: boolean }) => new Promise((resolve) => {
      release = () => {
        shown = body.showInGenerate;
        resolve({});
      };
    }));
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'More about Profile 1' }));
    const box = (await screen.findByRole('checkbox', { name: 'Show Profile 1 in Resume Generator' })) as HTMLInputElement;
    expect(box.checked).toBe(true);

    fireEvent.click(box);
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    fireEvent.click(box);
    expect(api.updateAccount).toHaveBeenCalledTimes(1);
    expect(api.updateAccount).toHaveBeenCalledWith('a1', { showInGenerate: false });

    release();
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(false);
  });

  it('puts the old value back when the save fails', async () => {
    api.listAccounts.mockResolvedValue({
      accounts: [profile(1, { showInGenerate: true })], pagination,
    });
    api.updateAccount.mockRejectedValue(new Error('Profile is locked'));
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'More about Profile 1' }));
    const box = (await screen.findByRole('checkbox', { name: 'Show Profile 1 in Resume Generator' })) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(true);
  });
});

describe('next steps', () => {
  // 1 on track, 2 tailoring, 3 idle, 4 waiting, 5 a unit without its draft, 6 on track with more interviews.
  const units = (o: Record<string, unknown>) =>
    [{ id: 'x', name: 'Core', roles: ['backend'], hasTemplate: true, hasPrompt: true, editedAt: null, ...o }];
  beforeEach(() => {
    listOf(
      profile(1), profile(2), profile(3),
      profile(4, { setupUnits: units({ editedAt: new Date().toISOString() }), setupDefaultId: 'x' }),
      profile(5, { setupUnits: units({ hasTemplate: false }), setupDefaultId: 'x' }),
      profile(6), profile(7, { archived: true }),
    );
    metricsOf(
      [metricsRow(1, 50, { interviews: 1 }), metricsRow(2, 90), metricsRow(3, 0), metricsRow(4, 40), metricsRow(5, 60), metricsRow(6, 10, { interviews: 4 })],
      { ...noAlerts, noInterviews: [flag(2, { tailored: 0 }), flag(4)], noApplies: [{ accountId: 'a3', name: 'Profile 3', idleDays: 36 }] },
    );
  });

  it('come first in the list, then the profiles with the most interviews', async () => {
    renderPage('/accounts');
    await screen.findByText('Set up tailoring', { selector: 'div' });
    expect(names()).toEqual(['Profile 5', 'Profile 2', 'Profile 3', 'Profile 4', 'Profile 6', 'Profile 1']);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Profile', 'Next step', 'Bids', 'Interviews', 'Interview rate', 'Resume score', 'Actions']);
    expect(within(rowOf(1)).getByText('On track')).toBeTruthy();
    expect(within(rowOf(5)).getByRole('link', { name: 'Fix unit for Profile 5' }).getAttribute('href')).toBe('/accounts/a5?tab=resumes&unit=x');
  });

  it('Active, Needs work and Archived are views; Needs work hides what is fine or waiting', async () => {
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('radio', { name: /Needs work.*3/ }));
    expect(screen.getByRole('radio', { name: /Active.*6/ })).toBeTruthy();
    expect(names()).toEqual(['Profile 5', 'Profile 2', 'Profile 3']);
    expect(seen.search).toBe('?status=work');
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }));
    expect(await screen.findByRole('link', { name: 'Profile 7' })).toBeTruthy();
    expect(names()).toEqual(['Profile 7']);
    expect(within(rowOf(7)).getByRole('button', { name: 'Unarchive Profile 7' })).toBeTruthy();
  });

  it('links carry the profiles that need work, in the order shown', async () => {
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('link', { name: 'Set up tailoring for Profile 2' }));
    expect(seen.pathname).toBe('/accounts/a2');
    expect(seen.state).toEqual({ queue: ['a5', 'a2', 'a3'] });
  });

  it('a header sorts every row, blanks last, and Needs work first puts the order back', async () => {
    metricsOf([metricsRow(1, 50), metricsRow(2, 90), metricsRow(6, 10)], noAlerts);
    renderPage('/accounts');
    await screen.findAllByText('On track');
    fireEvent.click(screen.getByRole('button', { name: 'Bids' }));
    expect(names().slice(0, 3)).toEqual(['Profile 2', 'Profile 1', 'Profile 6']);
    expect(screen.getByRole('columnheader', { name: /Bids/ }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByText('Sorted by bids, highest first.').getAttribute('role')).toBe('status');
    fireEvent.click(screen.getByRole('button', { name: /Bids/ }));
    expect(names().slice(0, 3)).toEqual(['Profile 6', 'Profile 1', 'Profile 2']);
    fireEvent.click(screen.getByRole('button', { name: 'Needs work first' }));
    expect(screen.queryByText(/^Sorted by/)).toBeNull();
    expect(names()[0]).toBe('Profile 5');
  });

  it('the arrow opens the rest of the numbers', async () => {
    metricsOf([metricsRow(1, 12, {
      selfBids: 5, bidderBids: 7, bidderBidsBy: [{ bidderId: 'b', name: 'Leo', bids: 7 }], interviews: 3,
      rounds: { decided: 4, passed: 3, passRate: 0.75 }, firstApply: '2026-01-02', lastApply: '2026-01-20',
    })], noAlerts);
    renderPage('/accounts');
    await screen.findAllByText('On track');
    const more = screen.getByRole('button', { name: 'More about Profile 1' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    const details = rowOf(1).nextElementSibling as HTMLElement;
    for (const text of ['Self: 5, Leo: 7', '3 of 4 passed', /Jan 2, 2026/, 'Setup']) expect(within(details).getByText(text)).toBeTruthy();
    expect(within(details).getByRole('checkbox', { name: 'Show Profile 1 in Resume Generator' })).toBeTruthy();
    fireEvent.click(more);
    expect(screen.queryByText('Self: 5, Leo: 7')).toBeNull();
  });

  it('no metrics: the rows stay, nothing reads On track, and Retry is offered', async () => {
    api.getProfileMetrics.mockRejectedValue(new Error('down'));
    renderPage('/accounts');
    expect(await screen.findByText("Couldn't load the numbers and next steps.")).toBeTruthy();
    expect(names()).toHaveLength(6);
    expect(screen.queryByText('On track')).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('a server that sends no alerts: Needs work says so instead of "Nothing needs work"', async () => {
    metricsOf([metricsRow(1, 50)], null);
    renderPage('/accounts?status=work');
    expect(await screen.findByText("Couldn't work out next steps")).toBeTruthy();
    expect(screen.queryByText('Nothing needs work')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Active/ }));
    await waitFor(() => expect(names()).toHaveLength(6));
    expect(screen.queryByText('On track')).toBeNull();
  });

  it('nothing to do: says so and offers every active profile', async () => {
    listOf(profile(1));
    metricsOf([metricsRow(1, 50)], noAlerts);
    renderPage('/accounts?status=work');
    expect(await screen.findByText('Nothing needs work')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all active' }));
    expect(await screen.findByText('Profile 1')).toBeTruthy();
  });

  it('an admin sees whose profile it is when viewing everyone', async () => {
    auth.user = { id: 'adm', role: 'admin' };
    listOf(profile(1, { ownerName: 'Omar' }));
    renderPage('/accounts?user=all');
    expect(within((await screen.findByRole('link', { name: 'Profile 1' })).closest('td')!).getByText(/Omar/)).toBeTruthy();
  });
});

describe('Archive', () => {
  beforeEach(() => {
    let archived = false;
    api.listAccounts.mockImplementation(async (p: { status: string }) => ({
      accounts: (p.status === 'archived') === archived ? [profile(1, { archived })] : [], pagination,
    }));
    api.updateAccount.mockImplementation(async (_id: string, body: { archived: boolean }) => {
      archived = body.archived;
      return {};
    });
    metricsOf([metricsRow(1, 0)], { ...noAlerts, noApplies: [{ accountId: 'a1', name: 'Profile 1', idleDays: 36 }] });
  });

  it('happens at once, and Undo brings the profile back after its row is gone', async () => {
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'Archive Profile 1' }));
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalledWith('a1', { archived: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Profile 1' })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.updateAccount).toHaveBeenLastCalledWith('a1', { archived: false }));
    expect(await screen.findByRole('link', { name: 'Profile 1' })).toBeTruthy();
  });

  it('a failed Undo says so', async () => {
    renderPage('/accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'Archive Profile 1' }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    api.updateAccount.mockRejectedValue({});
    await act(async () => { fireEvent.click(undo); });
    expect(await screen.findByText(/Couldn't unarchive "Profile 1"/)).toBeTruthy();
  });
});
