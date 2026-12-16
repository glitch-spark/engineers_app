// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const seen = { search: '' };
function Probe() {
  seen.search = useLocation().search;
  return null;
}

function renderPage(initial: string) {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[initial]}>
        <AccountsPage />
        <Probe />
      </MemoryRouter>
    </SWRConfig>,
  );
}

const pagination = { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false, hasPrev: false };

beforeEach(() => {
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
  it('asks for all time, 20 per page and the active profiles by default', async () => {
    renderPage('/accounts');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 20, search: '', status: 'active' });
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith({ weeks: 'all' }));
    expect(screen.getByPlaceholderText('Search profiles…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('reads the filters from the URL', async () => {
    renderPage('/accounts?status=archived&region=Asia&q=ann&size=50&page=2&range=custom&from=2026-01-01&to=2026-01-09');
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalled());
    expect(api.listAccounts).toHaveBeenCalledWith({
      page: 2, limit: 50, search: 'ann', status: 'archived', region: 'Asia',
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

  it('an unknown range falls back to All time', async () => {
    renderPage('/accounts?range=bogus&size=7&page=zero');
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith({ weeks: 'all' }));
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 20, search: '', status: 'active' });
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
      await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith({ weeks: 'all' }));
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
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 1, limit: 20, search: '', status: 'active' });
    expect(screen.queryByLabelText('User')).toBeNull();
  });
});

const profile = (n: number, extra: Record<string, unknown> = {}) => ({ _id: `a${n}`, name: `Profile ${n}`, createdBy: 'u1', ...extra });
const pageOf = (page: number) => ({ page, limit: 20, total: 45, totalPages: 3, hasPrev: page > 1, hasNext: page < 3 });

describe('the Profiles list while it loads, fails or pages', () => {
  it('a failed load shows the error with Retry, not "No profiles"', async () => {
    api.listAccounts
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ accounts: [profile(1)], pagination: pageOf(1) });
    renderPage('/accounts');
    expect(await screen.findByText("Couldn't load profiles")).toBeTruthy();
    expect(screen.queryByText(/No profiles/)).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Profiles pagination' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Profile 1')).toBeTruthy();
    expect(screen.queryByText("Couldn't load profiles")).toBeNull();
  });

  it('keeps the rows and the pager while the next page loads', async () => {
    let releasePage2: () => void = () => {};
    api.listAccounts.mockImplementation((p: { page: number }) => (p.page === 1
      ? Promise.resolve({ accounts: [profile(1), profile(2)], pagination: pageOf(1) })
      : new Promise((resolve) => {
        releasePage2 = () => resolve({ accounts: [profile(21)], pagination: pageOf(2) });
      })));
    renderPage('/accounts');
    expect(await screen.findByText('Profile 1')).toBeTruthy();
    const pager = screen.getByRole('navigation', { name: 'Profiles pagination' });
    fireEvent.click(within(pager).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.listAccounts).toHaveBeenCalledWith(expect.objectContaining({ page: 2 })));

    // The old rows stay (dimmed and busy), and the pager stays where it was.
    expect(screen.getByText('Profile 1')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Profiles' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Profiles pagination' })).toBe(pager);
    expect(pager.getAttribute('aria-busy')).toBe('true');

    releasePage2();
    expect(await screen.findByText('Profile 21')).toBeTruthy();
    expect(screen.queryByText('Profile 1')).toBeNull();
    expect(screen.getByRole('region', { name: 'Profiles' }).hasAttribute('aria-busy')).toBe(false);
    expect(pager.hasAttribute('aria-busy')).toBe(false);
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
      accounts: [profile(1, { showInGenerate: shown })], pagination: { ...pageOf(1), total: 1, totalPages: 1, hasNext: false },
    }));
    let release: () => void = () => {};
    api.updateAccount.mockImplementation((_id: string, body: { showInGenerate: boolean }) => new Promise((resolve) => {
      release = () => {
        shown = body.showInGenerate;
        resolve({});
      };
    }));
    renderPage('/accounts');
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
      accounts: [profile(1, { showInGenerate: true })], pagination: { ...pageOf(1), total: 1, totalPages: 1, hasNext: false },
    });
    api.updateAccount.mockRejectedValue(new Error('Profile is locked'));
    renderPage('/accounts');
    const box = (await screen.findByRole('checkbox', { name: 'Show Profile 1 in Resume Generator' })) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(true);
  });
});

const metricsRow = (n: number, bids: number) => ({
  accountId: `a${n}`, spanWeeks: 4, bids, selfBids: bids, bidderBids: 0, bidsPerWeek: bids / 4,
  interviews: 0, selfInterviews: 0, callerInterviews: 0, interviewsPerWeek: 0, interviewsPerBid: 0,
  lastApply: null, firstApply: null, rounds: null, tailorScore: null, matchScore: null,
});

describe('sorting the Profiles list', () => {
  it('with every profile on one page, sorts them all and says so', async () => {
    api.listAccounts.mockResolvedValue({
      accounts: [profile(1), profile(2)],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasPrev: false, hasNext: false },
    });
    api.getProfileMetrics.mockResolvedValue({ start: '2026-01-01', end: '2026-01-02', weeks: 'all', rows: [metricsRow(1, 5), metricsRow(2, 9)] });
    renderPage('/accounts');
    await screen.findByText('Profile 1');
    await waitFor(() => expect(screen.getAllByText('5').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'Bids' }));
    const names = () => screen.getAllByRole('link').map((l) => l.textContent).filter((t) => t?.startsWith('Profile '));
    expect(names()).toEqual(['Profile 2', 'Profile 1']);
    expect(screen.getByText('Sorted by bids, highest first, across all 2 profiles.').getAttribute('role')).toBe('status');
    expect(screen.getByRole('columnheader', { name: /Bids/ }).getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: /Bids/ }));
    expect(names()).toEqual(['Profile 1', 'Profile 2']);
    expect(screen.getByText('Sorted by bids, lowest first, across all 2 profiles.')).toBeTruthy();
  });

  it('with several pages, offers no sorting (it would order one page only) and says how to get it', async () => {
    api.listAccounts.mockResolvedValue({ accounts: [profile(1), profile(2)], pagination: pageOf(1) });
    renderPage('/accounts');
    await screen.findByText('Profile 1');
    expect(screen.queryByRole('button', { name: 'Bids' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Bids' })).toBeTruthy();
    expect(screen.getByText(/Sorting works when every profile fits on one page/)).toBeTruthy();
  });

  it('the name is the row\'s one link; the row itself has no click handler', async () => {
    api.listAccounts.mockResolvedValue({ accounts: [profile(1)], pagination: pageOf(1) });
    renderPage('/accounts');
    const link = await screen.findByRole('link', { name: 'Profile 1' });
    expect(link.getAttribute('href')).toBe('/accounts/a1');
    fireEvent.click(link.closest('tr')!.querySelector('td:nth-child(2)')!);
    expect(seen.search).toBe('');
  });

  it('keeps the pager after a failed page, and a click on that page retries it', async () => {
    api.listAccounts.mockImplementation((p: { page: number }) => (p.page === 1
      ? Promise.resolve({ accounts: [profile(1)], pagination: pageOf(1) })
      : Promise.reject(new TypeError('Failed to fetch'))));
    renderPage('/accounts');
    await screen.findByText('Profile 1');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Profiles pagination' })).getByRole('button', { name: 'Next' }));
    expect(await screen.findByText("Couldn't load profiles")).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Profiles pagination' })).toBeTruthy();
  });
});
