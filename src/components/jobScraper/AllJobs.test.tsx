// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import AllJobs from './AllJobs';
import { useDiscardGuard } from './useDiscardGuard';

const api = vi.hoisted(() => ({
  listScrapedJobs: vi.fn(), getScraperSettings: vi.fn(), getScraperSummary: vi.fn(), retryJobDetails: vi.fn(), getScrapedJob: vi.fn(),
  reviewDayJobs: vi.fn(), getScrapeRun: vi.fn(), fetchScrapedJobDescription: vi.fn(),
}));
const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const job = (id: string, title: string, extra: object = {}) => ({
  id, url: `https://x/${id}`, title, company: 'Northwind', companySize: null, sizeBand: 'gt5k', role: 'backend', location: 'Remote, United States',
  postedAt: new Date(Date.now() - 2 * 86_400_000 - 3_600_000).toISOString(), firstSeenAt: '2026-12-07T07:00:00', day: '2026-12-07',
  sites: [], possibleDuplicate: false, manual: false, addedBy: '', exportedAt: null, applied: false, details: 'done', detailsError: null,
  review: 'new', reviewBy: null, reviewAt: null, facts: null, ...extra,
});
const page = (jobs: object[], extra: object = {}) => ({ jobs, detailsPending: 0, pagination: { page: 1, limit: 25, total: jobs.length, totalPages: 1 }, ...extra });
const empty = page([]);
const settings = (sheetUrl: string) => ({ schedule: {}, serviceAccount: 'sa@x', sheet: { sheetUrl, manualSheetUrl: '' } });

let search = '';
function Probe() { search = useLocation().search; return null; }
function Page() { const d = useDiscardGuard(); return <><AllJobs discard={d} />{d.dialog}<Probe /></>; } // the Jobs page owns the guard
const renderTab = (url = '/jobs?step=all-jobs') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/jobs" element={<Page />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);
const last = () => api.listScrapedJobs.mock.calls.at(-1)![0] as Record<string, unknown>;
/** Opens (if closed) the dropdown whose button starts with `label`; returns its popover. */
const menu = (label: string) => {
  const btn = screen.getByRole('button', { name: new RegExp(`^${label}`) });
  if (btn.getAttribute('aria-expanded') !== 'true') fireEvent.click(btn);
  return screen.getByRole('dialog', { name: new RegExp(`^${label}`) });
};

beforeEach(() => {
  api.listScrapedJobs.mockResolvedValue(empty);
  api.getScraperSettings.mockResolvedValue(settings('https://s'));
  api.getScraperSummary.mockResolvedValue({ days: 7, since: '', sites: [{ site: 'dice' }, { site: 'himalayas' }], totals: {} });
  api.reviewDayJobs.mockResolvedValue({ updated: 1 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); auth.role = 'admin'; });

describe('AllJobs table', () => {
  it('Job / Fit / Posted / Day / Status; the day links to its Jobs day; status as text', async () => {
    api.listScrapedJobs.mockResolvedValue(page([
      job('j1', 'Senior Backend Engineer'),
      job('j2', 'Platform Engineer', { review: 'approved' }),
      job('j3', 'Data Engineer', { review: 'skipped' }),
      job('j4', 'Mobile Engineer', { applied: true, review: 'approved' }),
    ]));
    renderTab();
    const row = (await screen.findByRole('button', { name: 'Senior Backend Engineer' })).closest('tr')!;
    ['Job', 'Fit', 'Posted', 'Day', 'Status'].forEach((h) => expect(screen.getByRole('columnheader', { name: h })).toBeTruthy());
    expect(within(row).getByText('Northwind · Remote, United States')).toBeTruthy();
    expect(within(row).getByText('Backend · 5k+')).toBeTruthy();
    expect(within(row).getByText('2d')).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Mon 7 Dec' }).getAttribute('href')).toBe('/jobs?step=review&day=2026-12-07');
    expect(within(row).getByText('To review')).toBeTruthy();
    const status = (t: string) => within(screen.getByRole('button', { name: t }).closest('tr')!);
    expect(status('Platform Engineer').getByText('Approved')).toBeTruthy();
    expect(status('Data Engineer').getByText('Skipped')).toBeTruthy();
    expect(status('Mobile Engineer').getByText('Applied')).toBeTruthy();
  });

  it('shows an alert when the list request fails', async () => {
    api.listScrapedJobs.mockRejectedValue(new Error('boom'));
    renderTab();
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load jobs: boom");
  });

  it('clicking a job opens the Jobs panel (edit form); Approve reviews it on its own day', async () => {
    api.listScrapedJobs.mockResolvedValue(page([job('j1', 'Senior Backend Engineer')]));
    api.getScrapedJob.mockResolvedValue({ ...job('j1', 'Senior Backend Engineer'), description: 'About', edits: {}, suspectCompany: false, site: 'dice', sameCompanyToday: 1 });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Senior Backend Engineer' }));
    const panel = await screen.findByRole('complementary', { name: 'Job details' });
    expect(await within(panel).findByLabelText('Title')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-07', { status: 'approved', ids: ['j1'] }));
  });

  it('unsaved panel edits: another row asks "Discard changes?" first', async () => {
    api.listScrapedJobs.mockResolvedValue(page([job('j1', 'Senior Backend Engineer'), job('j2', 'Platform Engineer')]));
    api.getScrapedJob.mockImplementation(async (id: string) => ({ ...job(id, id), description: 'About', edits: {}, suspectCompany: false, site: 'dice', sameCompanyToday: 1 }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Senior Backend Engineer' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Platform Engineer' }));
    expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toBeTruthy();
  });

  it('unsaved panel edits: the Day link asks first; Discard follows it', async () => {
    api.listScrapedJobs.mockResolvedValue(page([job('j1', 'Senior Backend Engineer')]));
    api.getScrapedJob.mockResolvedValue({ ...job('j1', 'Senior Backend Engineer'), description: 'About', edits: {}, suspectCompany: false, site: 'dice', sameCompanyToday: 1 });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Senior Backend Engineer' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('link', { name: 'Mon 7 Dec' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(search).toBe('?step=review&day=2026-12-07'));
  });

  it('Retry on failed details calls the api and refetches', async () => {
    api.listScrapedJobs.mockResolvedValue(page([job('j1', '', { details: 'failed', detailsError: 'x' })]));
    api.retryJobDetails.mockResolvedValue({ id: 'j1', details: 'pending' });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.retryJobDetails).toHaveBeenCalledWith('j1'));
    await waitFor(() => expect(api.listScrapedJobs.mock.calls.length).toBeGreaterThan(1));
  });

  it('details pending count shown', async () => {
    api.listScrapedJobs.mockResolvedValue({ ...empty, detailsPending: 4 });
    renderTab();
    expect(await screen.findByText('4 details pending')).toBeTruthy();
  });

  it('a run filter (View jobs from a run) shows a chip that clears it', async () => {
    api.getScrapeRun.mockResolvedValue({ id: 'r1', startedAt: null, createdAt: '2026-12-07T07:00:00' });
    renderTab('/jobs?step=all-jobs&run=r1');
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ run: 'r1' })));
    fireEvent.click(screen.getByRole('button', { name: 'Clear run filter' }));
    await waitFor(() => expect(last()).not.toHaveProperty('run'));
  });
});

describe('AllJobs filters (same query as the old All jobs tab)', () => {
  it('defaults: hides dup, closed, Not SWE, skipped and applied; newest posted', async () => {
    renderTab();
    await waitFor(() => expect(api.listScrapedJobs).toHaveBeenCalled());
    expect(last()).toEqual({ dup: 'hide', sort: 'posted', page: 1, limit: 20 });
  });

  it('search sends q', async () => {
    renderTab();
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'backend' } });
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ q: 'backend' })), { timeout: 3000 });
  });

  it('Location dropdown (day review labels) sends location', async () => {
    renderTab();
    fireEvent.click(within(menu('Location')).getByLabelText('US'));
    fireEvent.click(within(menu('Location')).getByLabelText('Worldwide'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ location: 'us,worldwide' })));
    expect(screen.getByRole('button', { name: /^Location: US \+1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeTruthy();
  });

  it('Site, Role, Size and Posted dropdowns map to site / role / size / postedFrom-To', async () => {
    renderTab();
    await screen.findByRole('button', { name: /Site/ });
    await waitFor(() => expect(api.getScraperSummary).toHaveBeenCalled());
    fireEvent.click(within(menu('Site')).getByLabelText('dice'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ site: 'dice' })));
    fireEvent.click(within(menu('Role')).getByLabelText('Backend'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ role: 'backend' })));
    fireEvent.click(within(menu('Size')).getByLabelText('5k+'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ size: 'gt5k' })));
    const posted = menu('Posted');
    fireEvent.change(within(posted).getByLabelText('Posted from'), { target: { value: '2026-12-01' } });
    fireEvent.change(within(posted).getByLabelText('Posted to'), { target: { value: '2026-12-05' } });
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ postedFrom: '2026-12-01', postedTo: '2026-12-05' })));
    expect(search).toContain('site=dice');
    expect(search).toContain('step=all-jobs');
  });

  it('a site missing from the summary stays listed', async () => {
    renderTab('/jobs?step=all-jobs&site=oldsite');
    await waitFor(() => expect(api.getScraperSummary).toHaveBeenCalled());
    expect(within(menu('Site')).getByLabelText('oldsite')).toBeTruthy();
  });

  it('More holds Exported, Source, Duplicates and the three checkboxes', async () => {
    renderTab();
    const more = menu('More');
    fireEvent.change(within(more).getByLabelText('Exported'), { target: { value: 'no' } });
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ exported: 'no' })));
    fireEvent.change(within(menu('More')).getByLabelText('Source'), { target: { value: 'manual' } });
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ source: 'manual' })));
    fireEvent.change(within(menu('More')).getByLabelText('Duplicates'), { target: { value: 'only' } });
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ dup: 'only' })));
    fireEvent.click(within(menu('More')).getByLabelText('Show closed'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ closed: 'show' })));
    fireEvent.click(within(menu('More')).getByLabelText('Show Not SWE'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ nonswe: 'show' })));
    fireEvent.click(within(menu('More')).getByLabelText('Show skipped and applied'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ show: 'all' })));
    expect(screen.getByRole('button', { name: /More \(6 on\)/ })).toBeTruthy();
  });

  it('Sort: Newest seen sends sort=seen and is not a filter for Clear all', async () => {
    renderTab();
    fireEvent.click(within(menu('Sort')).getByLabelText('Newest seen'));
    await waitFor(() => expect(last()).toEqual(expect.objectContaining({ sort: 'seen' })));
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });

  it('Clear all shows when a filter is on and resets every filter, show=all included', async () => {
    renderTab('/jobs?step=all-jobs&closed=show&show=all&role=backend');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(last()).toEqual({ dup: 'hide', sort: 'posted', page: 1, limit: 20 }));
    expect(search).toBe('?step=all-jobs');
  });

  describe('polling', () => {
    afterEach(() => vi.useRealTimers());
    const run = async (pending: number) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      api.listScrapedJobs.mockResolvedValue({ ...empty, detailsPending: pending });
      renderTab();
      await screen.findByText(/No jobs match/);
      const before = api.listScrapedJobs.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
      return api.listScrapedJobs.mock.calls.length - before;
    };
    it('refetches every 10s while details pending', async () => { expect(await run(2)).toBeGreaterThan(0); });
    it('does not poll when none pending', async () => { expect(await run(0)).toBe(0); });
  });
});

describe('AllJobs export', () => {
  it('without a sheet link: disabled for staff, open for admin', async () => {
    api.getScraperSettings.mockResolvedValue(settings(''));
    auth.role = 'staff';
    renderTab();
    const btn = (await screen.findByRole('button', { name: /Export to master sheet/ })) as HTMLButtonElement;
    await waitFor(() => expect(btn.title).toBe('Ask an admin to set the sheet link'));
    expect(btn.disabled).toBe(true);
    cleanup();
    auth.role = 'admin';
    renderTab();
    const adminBtn = (await screen.findByRole('button', { name: /Export to master sheet/ })) as HTMLButtonElement;
    await waitFor(() => expect(adminBtn.disabled).toBe(false));
    fireEvent.click(adminBtn);
    expect(await screen.findByLabelText('Master sheet')).toBeTruthy();
  });
});
