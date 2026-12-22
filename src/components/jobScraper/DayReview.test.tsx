// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import DayReview from './DayReview';
import { useDiscardGuard } from './useDiscardGuard';

/** The page owns the unsaved-edits guard and renders its dialog. */
function Review(props: Omit<Parameters<typeof DayReview>[0], 'discard'>) {
  const d = useDiscardGuard();
  return <><DayReview {...props} discard={d} />{d.dialog}</>;
}

const api = vi.hoisted(() => ({ getScrapeDay: vi.fn(), listDayJobs: vi.fn(), reviewDayJobs: vi.fn(), getScraperSummary: vi.fn(), getScraperSettings: vi.fn(), getDayGroups: vi.fn(), getScrapedJob: vi.fn(),
  // these tests use each person's own filters (a server without team filters); DayReview.teamFilters.test.tsx covers the team's
  getTeamFilters: vi.fn(async () => { const { ApiError } = await import('../../api/client'); throw new ApiError(404, null); }),
  getReviewPlan: vi.fn(async () => ({ plan: null, available: null })),
  getBadCompanies: vi.fn(async () => ({ companies: [{ name: 'Indeed', on: true }, { name: 'Turing', on: false }] })) }));
// a review lead: Approve goes straight to To tailor (a reviewer's waiting approval is in DayReview.assign.test.tsx)
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'staff', canLeadReview: true } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const DAY = { day: '2026-12-02', newJobs: 1338, approved: 412, skipped: 866, toReview: 60, scrape: null, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 } };
const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000 - 3_600_000).toISOString();
const job = (id: string, title: string, extra: object = {}) => ({
  id, url: `https://x/${id}`, title, company: 'Akuity', companySize: '11-50', sizeBand: 'gt5k', role: 'backend', location: 'Remote · US',
  postedAt: threeDaysAgo, firstSeenAt: '2026-12-02T07:00:00', sites: [{ site: 'himalayas', firstSeenAt: '2026-12-02T07:00:00' }],
  possibleDuplicate: false, manual: false, addedBy: '', exportedAt: '2026-12-02T09:00:00', applied: false, details: 'done', detailsError: null,
  review: 'new', reviewBy: null, reviewAt: null,
  facts: { workMode: 'remote', locations: ['US'], workAuth: 'unknown', clearance: 'none', seniority: 'senior', minYears: 5, source: 'rules' },
  ...extra,
});
const CLEARANCE = { workMode: 'onsite', locations: [], workAuth: 'unknown', clearance: 'required', seniority: null, minYears: null, source: 'rules' };
const PAGE = {
  jobs: [
    job('j1', 'Senior Backend Engineer'),
    job('j2', 'Platform Engineer', { review: 'skipped' }),
    job('j3', 'Cyber Systems Engineer', { facts: CLEARANCE }),
  ],
  pagination: { page: 1, limit: 25, total: 3, totalPages: 1, hasNext: false, hasPrev: false },
  sourceCounts: { all: 412, scraped: 398, manual: 14, sites: { builtin: 121, jobright: 88 } },
};
const GROUP_JOB = job('g1', 'Acme Group Role', { company: 'Acme' });
const detail = (id: string) => ({ ...[...PAGE.jobs, GROUP_JOB].find((j) => j.id === id), day: '2026-12-02', description: 'About the role', edits: {}, suspectCompany: false, site: 'himalayas', sameCompanyToday: 1 });

const onApproved = vi.fn();
const renderAt = (url = '/jobs/days/2026-12-02') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/jobs/days/:day" element={<Review day="2026-12-02" onApproved={onApproved} />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);
const lastParams = () => api.listDayJobs.mock.calls.at(-1)![1] as Record<string, string>;
const row = (title: string) => screen.getByRole('link', { name: title }).closest('tr') as HTMLElement;
/** A row opens its job through a real button stretched over the row (no click handler on the <tr>). */
const openRow = (inRow: HTMLElement) => fireEvent.click(within(inRow.closest('tr')!).getByRole('button', { name: /show details/ }));

beforeEach(() => {
  localStorage.clear(); // To review remembers filters per browser
  api.getScrapeDay.mockResolvedValue(DAY);
  api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => (p.companyKey ? { ...PAGE, jobs: [GROUP_JOB] } : PAGE));
  api.reviewDayJobs.mockResolvedValue({ updated: 1 });
  api.getScraperSettings.mockResolvedValue({ sheet: { sheetUrl: 'https://s', manualSheetUrl: '' }, serviceAccount: null });
  api.getDayGroups.mockResolvedValue({ groups: [{ companyKey: 'acme', company: 'Acme', count: 6, titles: 2, toReview: 6 }] });
  api.getScrapedJob.mockImplementation(async (id: string) => detail(id));
  api.getScraperSummary.mockResolvedValue({ days: 7, since: '', sites: [{ site: 'himalayas' }], totals: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const menu = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog', { name: typeof name === 'string' ? name.split(':')[0] : undefined });
};

describe('DayReview table', () => {
  it('Bad companies sits next to Bad sites and says how many of the day\'s jobs the ticked ones hide', async () => {
    api.listDayJobs.mockResolvedValue({ ...PAGE, badCompanyCounts: { Indeed: 4, Turing: 9 } });
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    await screen.findByRole('button', { name: /^Bad companies: 1 on/ });
    const dialog = menu(/^Bad companies: 1 on/);
    expect(within(dialog).getByText('4 jobs hidden')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Bad sites/ })).toBeTruthy();
  });

  it('has Job / Fit / Posted / Decision columns and none of the old ones', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim()).filter(Boolean);
    expect(headers).toEqual(['Job', 'Fit', 'Posted', 'Decision']);
    const r = row('Senior Backend Engineer');
    expect(r.textContent).toContain('Akuity · Remote · US');
    expect(r.textContent).toContain('Backend · Senior · Remote · 5k+');
    expect(within(r).getByText('3d')).toBeTruthy();
    expect(r.textContent).not.toContain('himalayas');
    expect(r.textContent).not.toMatch(/\bnew\b/);
    // the title links to the posting, and the explicit Open link button (left of Skip): no hover icon
    expect(within(r).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://x/j1', 'https://x/j1']);
    expect(within(r).getByRole('link', { name: /^Open link/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();
  });

  it('a warning sits under Fit in amber', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Cyber Systems Engineer' });
    expect(within(row('Cyber Systems Engineer')).getByText('May need a security clearance')).toBeTruthy();
    expect(row('Senior Backend Engineer').textContent).not.toContain('clearance');
  });

  it('Approve / Skip review one job; approve tells the page', async () => {
    renderAt();
    const r = (await screen.findByRole('link', { name: 'Senior Backend Engineer' })).closest('tr') as HTMLElement;
    fireEvent.click(within(r).getByRole('button', { name: 'Approve Senior Backend Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'approved', ids: ['j1'] }));
    await waitFor(() => expect(onApproved).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Skip Cyber Systems Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenLastCalledWith('2026-12-02', { status: 'skipped', ids: ['j3'] }));
  });

  it('a decided row shows its status and Undo instead of the buttons', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Platform Engineer' });
    const r = row('Platform Engineer');
    expect(within(r).getByText('Skipped')).toBeTruthy();
    expect(within(r).queryByRole('button', { name: /^Approve/ })).toBeNull();
    fireEvent.click(within(r).getByRole('button', { name: 'Undo Platform Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'new', ids: ['j2'] }));
  });

  it('selecting rows shows the bulk bar: Approve N, Skip N, Clear', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.queryByText(/selected/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cyber Systems Engineer' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'approved', ids: ['j1', 'j3'] }));
    await waitFor(() => expect(screen.queryByText(/selected/)).toBeNull());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Platform Engineer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip 1' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenLastCalledWith('2026-12-02', { status: 'skipped', ids: ['j2'] }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText(/selected/)).toBeNull();
  });
});

describe('DayReview grouping', () => {
  it('a light header row in the same table with Skip all of the undecided', async () => {
    renderAt();
    const header = await screen.findByRole('button', { name: /Acme · 6 jobs/ });
    expect(header.closest('table')).toBe((await screen.findByRole('link', { name: 'Senior Backend Engineer' })).closest('table'));
    // The first group opens on load.
    expect(await screen.findByRole('link', { name: 'Acme Group Role' })).toBeTruthy();
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(row('Acme Group Role').closest('table')).toBe(header.closest('table'));
    const skipAll = screen.getByRole('button', { name: 'Skip all Acme' });
    expect(skipAll.textContent).toBe('Skip all 6');
    fireEvent.click(skipAll);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip 6 jobs' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', expect.objectContaining({ status: 'skipped', filters: expect.objectContaining({ companyKey: 'acme' }) })));
  });

  it('no Skip all when nothing in the group is undecided', async () => {
    api.getDayGroups.mockResolvedValue({ groups: [{ companyKey: 'acme', company: 'Acme', count: 6, titles: 2, toReview: 0 }] });
    renderAt();
    await screen.findByRole('button', { name: /Acme · 6 jobs/ });
    expect(screen.queryByRole('button', { name: 'Skip all Acme' })).toBeNull();
  });
});

// A server that honours review state: decided jobs leave the To review list and the groups.
function stateful() {
  const status: Record<string, string> = {};
  const open = (jobs: { id: string }[]) => jobs.filter((j) => !status[j.id] || status[j.id] === 'new');
  api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => {
    const jobs = p.companyKey ? [GROUP_JOB] : PAGE.jobs.filter((j) => j.id !== 'j2');
    return { ...PAGE, jobs: p.review === 'new' ? open(jobs) : jobs };
  });
  api.getDayGroups.mockImplementation(async () => ({ groups: open([GROUP_JOB]).length ? [{ companyKey: 'acme', company: 'Acme', count: 1, titles: 1, toReview: 1 }] : [] }));
  api.reviewDayJobs.mockImplementation(async (_d: string, b: { status: string; ids?: string[]; filters?: Record<string, string> }) => {
    const ids = b.ids ?? (b.filters?.companyKey ? ['g1'] : []);
    for (const id of ids) status[id] = b.status;
    return { updated: ids.length };
  });
}

describe('DayReview decided rows stay in place', () => {
  it('an approved row stays on To review with Undo; Undo brings the buttons back', async () => {
    stateful();
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Senior Backend Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.listDayJobs.mock.calls.filter(([, p]) => !p.companyKey).length).toBeGreaterThan(1));
    expect(await within(row('Senior Backend Engineer')).findByText('✓ Approved')).toBeTruthy();
    fireEvent.click(within(row('Senior Backend Engineer')).getByRole('button', { name: 'Undo Senior Backend Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenLastCalledWith('2026-12-02', { status: 'new', ids: ['j1'] }));
    expect(await screen.findByRole('button', { name: 'Approve Senior Backend Engineer' })).toBeTruthy();
  });

  it('bulk approve keeps the rows, decided; a tab change drops them', async () => {
    stateful();
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cyber Systems Engineer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2' }));
    await waitFor(() => expect(screen.getAllByText('✓ Approved')).toHaveLength(2));
    await waitFor(() => expect(api.listDayJobs.mock.calls.filter(([, p]) => !p.companyKey).length).toBeGreaterThan(1));
    expect(screen.getAllByText('✓ Approved')).toHaveLength(2);
    fireEvent.click(within(menu('Show: To review')).getByRole('radio', { name: /^Skipped/ }));
    await waitFor(() => expect(lastParams().review).toBe('skipped'));
    fireEvent.click(within(menu('Show: Skipped')).getByRole('radio', { name: /^To review/ }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Senior Backend Engineer' })).toBeNull());
  });

  it('group Skip all keeps the open group and its rows, skipped', async () => {
    stateful();
    renderAt();
    await screen.findByRole('link', { name: 'Acme Group Role' });
    fireEvent.click(screen.getByRole('button', { name: 'Skip all Acme' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip 1 jobs' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalled());
    await waitFor(() => expect(api.getDayGroups.mock.calls.length).toBeGreaterThan(1));
    expect(await within(row('Acme Group Role')).findByText('Skipped')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Acme · 1 job/ })).toBeTruthy();
  });
});

describe('DayReview filters', () => {

  it('one row: search, then Role / Location / Work mode / Posted / Size / More buttons showing their values', async () => {
    renderAt('/jobs/days/2026-12-02?band=le1k&location=us,worldwide&posted=24h');
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.getByLabelText('Search').closest('div')!.parentElement!.querySelector('label.sr-only')).toBeTruthy();
    expect(screen.getByLabelText('Search').getAttribute('placeholder')).toBe('Title or company…');
    for (const name of ['Show: To review', 'Role: All SWE', 'Location: US +1', 'Work mode: Any', 'Posted: 24 h', 'Size: ≤1k', 'More']) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-expanded')).toBe('false');
    }
    expect(screen.getByRole('checkbox', { name: 'Group by company' })).toBeTruthy();
    // the old tall boxes and the expanding panel are gone
    expect(screen.queryByRole('button', { name: /More filters/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Hide clearance required' })).toBeNull();
  });

  it('a checkbox list updates the URL filter; Clear inside empties it; Escape and outside click close', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    let g = menu('Location: Any');
    expect(screen.getByRole('button', { name: 'Location: Any' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(g).getByRole('checkbox', { name: 'US' }));
    await waitFor(() => expect(lastParams().location).toBe('us'));
    expect(screen.getByRole('button', { name: 'Location: US' })).toBeTruthy();
    fireEvent.click(within(g).getByRole('checkbox', { name: 'Worldwide' }));
    await waitFor(() => expect(lastParams().location).toBe('us,worldwide'));
    fireEvent.click(within(g).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(lastParams().location).toBeUndefined());
    fireEvent.keyDown(g, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Location' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Location: Any' }));
    g = menu('Size: Any');
    fireEvent.click(within(g).getByRole('checkbox', { name: '5k+' }));
    await waitFor(() => expect(lastParams().size).toBe('gt5k'));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog', { name: 'Size' })).toBeNull();
  });

  it('Posted is a radio list; Role and Work mode are checkbox lists', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    fireEvent.click(within(menu('Posted: Any')).getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams().posted).toBe('7d'));
    expect(screen.getByRole('button', { name: 'Posted: 7 d' })).toBeTruthy();
    fireEvent.click(within(menu('Role: All SWE')).getByRole('checkbox', { name: 'Backend' }));
    await waitFor(() => expect(lastParams().role).toBe('backend'));
    fireEvent.click(within(menu('Work mode: Any')).getByRole('checkbox', { name: 'Remote' }));
    await waitFor(() => expect(lastParams().workMode).toBe('remote'));
  });

  it('More holds Seniority, Duplicates and the three checkboxes (Site moved to Source)', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const g = menu('More');
    expect(within(g).queryByLabelText('Site')).toBeNull();
    expect(within(g).getByLabelText('Duplicates')).toBeTruthy();
    expect(within(g).getByRole('checkbox', { name: 'Hide US-citizens-only' })).toBeTruthy();
    expect(within(g).getByRole('checkbox', { name: 'Show Not SWE' })).toBeTruthy();
    fireEvent.click(within(within(g).getByRole('group', { name: 'Seniority' })).getByRole('checkbox', { name: 'Senior' }));
    await waitFor(() => expect(lastParams().seniority).toBe('senior'));
    fireEvent.click(within(g).getByRole('checkbox', { name: 'Hide clearance required' }));
    await waitFor(() => expect(lastParams().hideClearance).toBe('false'));
    expect(screen.getByRole('button', { name: 'More (2 on)' })).toBeTruthy();
  });

  it('Source sits after Show: radios with the day\'s counts, then one per scraped site', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons.findIndex((t) => t?.startsWith('Source:'))).toBe(buttons.findIndex((t) => t?.startsWith('Show:')) + 1);
    const g = menu('Source: All');
    expect(within(g).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(
      ['All sources 412', 'Scraped 398', 'Manual sheet 14', 'builtin 121', 'jobright 88']);
    expect(within(g).getByText('Scraped from one site')).toBeTruthy();
    fireEvent.click(within(g).getByRole('radio', { name: 'Manual sheet 14' }));
    await waitFor(() => expect(lastParams().source).toBe('manual'));
    expect(screen.getByRole('button', { name: 'Source: Manual sheet' })).toBeTruthy();
    fireEvent.click(within(menu('Source: Manual sheet')).getByRole('radio', { name: 'builtin 121' }));
    await waitFor(() => expect(lastParams().source).toBe('site:builtin'));
    expect(screen.getByRole('button', { name: 'Source: builtin' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(lastParams().source).toBeUndefined());
  });

  it('an old ?site= link shows as that site under Source', async () => {
    renderAt('/jobs/days/2026-12-02?site=dice');
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(lastParams().source).toBe('site:dice');
    expect(lastParams().site).toBeUndefined();
    expect(within(menu('Source: dice')).getByRole('radio', { name: 'dice 0' })).toHaveProperty('checked', true);
  });

  it('a manual job shows a muted Manual tag next to its title; scraped ones none', async () => {
    api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => (
      { ...PAGE, jobs: p.companyKey ? [GROUP_JOB] : [job('m1', 'Manual Role', { manual: true }), job('s1', 'Scraped Role')] }));
    renderAt();
    await screen.findByRole('link', { name: 'Manual Role' });
    expect(within(row('Manual Role')).getByText('Manual')).toBeTruthy();
    expect(within(row('Scraped Role')).queryByText('Manual')).toBeNull();
  });

  it('Clear all shows only when a filter is on and resets every filter', async () => {
    renderAt('/jobs/days/2026-12-02?location=us&band=le1k&seniority=senior');
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(lastParams().location).toBeUndefined());
    expect(lastParams().size).toBeUndefined();
    expect(lastParams().seniority).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Location: Any' })).toBeTruthy();
  });

  it('has no sub-tab row; Show is the first button after search and lists the counts', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.queryByRole('tablist', { name: 'Review status' })).toBeNull();
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons.findIndex((t) => t?.startsWith('Show:'))).toBeLessThan(buttons.findIndex((t) => t?.startsWith('Role:')));
    const g = menu('Show: To review');
    expect(within(g).getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['To review 60', 'Skipped 866', 'All 1,338']);
    fireEvent.click(within(g).getByRole('radio', { name: 'Skipped 866' }));
    await waitFor(() => expect(lastParams().review).toBe('skipped'));
    expect(screen.queryByRole('dialog', { name: 'Show' })).toBeNull();  // a single pick closes the list
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show: Skipped' }));
  });

  it('Show counts and the reported to-review count follow the filters, not the day totals', async () => {
    const onReviewCount = vi.fn();
    api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => ({
      ...PAGE, reviewCounts: p.q ? { new: 2, approved: 1, skipped: 0, all: 3 } : { new: 194, approved: 300, skipped: 500, all: 994 },
    }));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 }}>
        <MemoryRouter initialEntries={['/jobs/days/2026-12-02']}>
          <Routes><Route path="/jobs/days/:day" element={<Review day="2026-12-02" onReviewCount={onReviewCount} />} /></Routes>
        </MemoryRouter>
      </SWRConfig>,
    );
    await waitFor(() => expect(onReviewCount).toHaveBeenLastCalledWith(194));
    const labels = () => within(menu('Show: To review')).getAllByRole('radio').map((r) => r.closest('label')!.textContent);
    expect(labels()).toEqual(['To review 194', 'Skipped 500', 'All 994']);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'acme' } });
    await waitFor(() => expect(onReviewCount).toHaveBeenLastCalledWith(2));
  });

  it('Show counts fall back to the day totals when the list has no review counts', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(within(menu('Show: To review')).getAllByRole('radio')[0].closest('label')!.textContent).toBe('To review 60');
  });

  it('honours ?review= in the URL, and Show alone does not make Clear all appear', async () => {
    renderAt('/jobs/days/2026-12-02?review=skipped');
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.getByRole('button', { name: 'Show: Skipped' })).toBeTruthy();
    expect(lastParams().review).toBe('skipped');
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });

  it('an old ?review=approved link shows To review (approved jobs have their own step)', async () => {
    renderAt('/jobs/days/2026-12-02?review=approved');
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.getByRole('button', { name: 'Show: To review' })).toBeTruthy();
    expect(lastParams().review).toBe('new');
  });
});

describe('DayReview panel', () => {
  it('empty state, then the job: description first, Approve / Skip / Next', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.getByText('Click a job to read it here.')).toBeTruthy();
    openRow(screen.getByRole('link', { name: 'Senior Backend Engineer' }));
    const panel = await screen.findByRole('complementary', { name: 'Job details' });
    expect(await within(panel).findByRole('heading', { name: 'Senior Backend Engineer', level: 2 })).toBeTruthy();
    expect((within(panel).getByLabelText('Description') as HTMLTextAreaElement).value).toBe('About the role');
    expect(within(panel).getByLabelText('Company')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Open posting' }).getAttribute('href')).toBe('https://x/j1');
    fireEvent.click(within(panel).getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Platform Engineer', level: 2 })).toBeTruthy();
  });
});

describe('DayReview open links', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the title is a link that does not open the panel; the row\'s real button (click or Enter) does', async () => {
    renderAt();
    const link = await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(link.getAttribute('href')).toBe('https://x/j1');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(within(link.closest('tr')!).getByRole('link', { name: /^Open link/ }).getAttribute('href')).toBe('https://x/j1');
    fireEvent.click(link);
    expect(screen.getByText('Click a job to read it here.')).toBeTruthy();
    expect(link.closest('tr')!.getAttribute('tabindex')).toBeNull(); // the row itself is not a fake button
    openRow(link); // a native button: Enter and Space press it
    expect(await screen.findByRole('heading', { name: 'Senior Backend Engineer', level: 2 })).toBeTruthy();
  });

  it('a job without a url is plain text', async () => {
    api.listDayJobs.mockResolvedValue({ ...PAGE, jobs: [job('n1', 'No Link Role', { url: '' })] });
    renderAt();
    // The mock answers the open company group too, so the title can show twice (group row and list row).
    expect((await screen.findAllByText('No Link Role')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'No Link Role' })).toBeNull();
  });

  it('Open N postings is first in the bar and opens each selected url, skipping rows without one', async () => {
    const open = vi.fn(() => ({}));
    vi.stubGlobal('open', open);
    api.listDayJobs.mockResolvedValue({ ...PAGE, jobs: [job('j1', 'One'), job('j2', 'Two', { url: '' })] });
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select One' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Two' }));
    const btn = screen.getByRole('button', { name: 'Open 1 posting ↗' }); // counts what will open
    expect(screen.getByText('2 selected').nextElementSibling).toBe(btn);
    expect(btn.className).toContain('btn-outline');
    expect(screen.getByRole('button', { name: 'Approve 2' }).className).toContain('btn-success');
    fireEvent.click(btn);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://x/j1', '_blank');
    expect(notify.info).toHaveBeenCalledWith('Opened 1. 1 had no link and was skipped.');
  });
});

describe('DayReview open links after a refresh', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Group rows have no checkbox today; the same URL map covers any selected job that leaves the loaded lists.
  it('a selected job another reviewer just decided (gone from the refreshed list) still opens', async () => {
    const open = vi.fn(() => ({}));
    vi.stubGlobal('open', open);
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cyber Systems Engineer' }));
    api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => (p.companyKey ? { ...PAGE, jobs: [GROUP_JOB] } : { ...PAGE, jobs: [PAGE.jobs[1], PAGE.jobs[2]] }));
    fireEvent.focus(window);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Senior Backend Engineer' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Open 2 postings ↗' }));
    expect((open.mock.calls as unknown as string[][]).map((c) => c[0]).sort()).toEqual(['https://x/j1', 'https://x/j3']);
    expect(notify.info).not.toHaveBeenCalled();
  });
});

describe('DayReview unsaved edits', () => {
  it('clicking another row asks "Discard changes?" before the panel switches', async () => {
    renderAt();
    openRow(await screen.findByRole('link', { name: 'Senior Backend Engineer' }));
    const panel = await screen.findByRole('complementary', { name: 'Job details' });
    fireEvent.change(await within(panel).findByLabelText('Company'), { target: { value: 'Edited Co' } });
    openRow(screen.getByRole('link', { name: 'Platform Engineer' }));
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Platform Engineer', level: 2 })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect((within(panel).getByLabelText('Company') as HTMLInputElement).value).toBe('Edited Co');
    openRow(screen.getByRole('link', { name: 'Platform Engineer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('heading', { name: 'Platform Engineer', level: 2 })).toBeTruthy();
  });
});

describe('DayReview unsaved edits and search', () => {
  it('Cancel on the discard prompt puts the search box back to the URL value; unsaved edits warn on unload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderAt();
      openRow(await screen.findByRole('link', { name: 'Senior Backend Engineer' }));
      const panel = await screen.findByRole('complementary', { name: 'Job details' });
      fireEvent.change(await within(panel).findByLabelText('Company'), { target: { value: 'Edited Co' } });
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'rust' } });
      await vi.advanceTimersByTimeAsync(400);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('')); // the dialog answers asynchronously
      expect((within(panel).getByLabelText('Company') as HTMLInputElement).value).toBe('Edited Co');
    } finally { vi.useRealTimers(); }
  });
});

describe('DayReview waiting, errors and double clicks', () => {
  it('a failed load shows ErrorState with Retry, not "No jobs match these filters." or "Approve all … matching"', async () => {
    api.listDayJobs.mockRejectedValue(new Error('down'));
    api.getDayGroups.mockResolvedValue({ groups: [] });
    renderAt();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load jobs")).toBeTruthy();
    expect(screen.queryByText(/No jobs match/)).toBeNull();
    expect(screen.queryByRole('button', { name: /matching/ })).toBeNull();
    api.listDayJobs.mockImplementation(async () => PAGE);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Senior Backend Engineer' })).toBeTruthy();
  });

  it('sends one request on a double click (row Approve), and the pressed button says Approving…', async () => {
    let done!: (v: unknown) => void;
    api.reviewDayJobs.mockReturnValueOnce(new Promise((r) => { done = r; }));
    renderAt();
    const btn = await screen.findByRole('button', { name: 'Approve Senior Backend Engineer' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(api.reviewDayJobs).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent).toBe('Approving…');
    done({ updated: 1 });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve Senior Backend Engineer' })).toBeNull()); // decided: Undo instead
    expect(api.reviewDayJobs).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows on screen, marked busy, while the next filter\'s list loads', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    let done!: (v: unknown) => void;
    api.listDayJobs.mockImplementation((_d: string, p: Record<string, string>) => (p.companyKey ? Promise.resolve({ ...PAGE, jobs: [GROUP_JOB] }) : new Promise((r) => { done = r; })));
    fireEvent.click(within(menu('Posted: Any')).getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(api.listDayJobs.mock.calls.some(([, p]) => !p.companyKey && p.posted === '7d')).toBe(true));
    expect(screen.getByRole('link', { name: 'Senior Backend Engineer' }).closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
    done(PAGE);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Senior Backend Engineer' }).closest('[aria-busy="true"]')).toBeNull());
  });

  it('an empty list without filters says nothing is left to review (no "match these filters", no "Approve all 0")', async () => {
    api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => (
      { ...PAGE, jobs: p.companyKey ? [GROUP_JOB] : [], pagination: { ...PAGE.pagination, total: 0 } }));
    api.getDayGroups.mockResolvedValue({ groups: [] });
    renderAt();
    expect(await screen.findByText('Nothing left to review on this day')).toBeTruthy();
    expect(screen.queryByText(/match these filters/)).toBeNull();
    expect(screen.queryByRole('button', { name: /matching/ })).toBeNull();
    cleanup();
    renderAt('/jobs/days/2026-12-02?location=us');
    expect(await screen.findByText('No jobs match these filters')).toBeTruthy();
  });

  it('Export filtered… opens at once, with a loading state while the scraper settings load', async () => {
    api.getScraperSettings.mockReturnValue(new Promise(() => {}));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <MemoryRouter initialEntries={['/jobs/days/2026-12-02']}>
          <Routes><Route path="/jobs/days/:day" element={<Review day="2026-12-02" exporting onExportClose={vi.fn()} />} /></Routes>
        </MemoryRouter>
      </SWRConfig>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Export to master sheet' });
    expect(within(dialog).getByRole('status').textContent).toMatch(/Loading/);
  });
});

describe('DayReview filter popovers', () => {
  it('Posted closes on a preset pick but stays open for Custom; buttons say they open a popup', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    expect(screen.getByRole('button', { name: 'Posted: Any' }).getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(within(menu('Posted: Any')).getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams().posted).toBe('7d'));
    expect(screen.queryByRole('dialog', { name: 'Posted' })).toBeNull();
    fireEvent.click(within(menu('Posted: 7 d')).getByRole('radio', { name: 'custom' }));
    expect(await screen.findByLabelText('Posted from')).toBeTruthy();
  });

  it('a popover closes when focus tabs out of it', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const g = menu('Location: Any');
    fireEvent.blur(within(g).getByRole('checkbox', { name: 'US' }), { relatedTarget: screen.getByLabelText('Search') });
    expect(screen.queryByRole('dialog', { name: 'Location' })).toBeNull();
  });

  it('a popover that would run off the right edge is aligned to its button end', async () => {
    renderAt();
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ right: window.innerWidth + 50 } as DOMRect);
    const g = menu('More');
    rect.mockRestore();
    expect(g.className).toContain('right-0');
    expect(g.className).not.toContain('left-0');
  });

  it('a pick keeps list values it does not know (old links)', async () => {
    let search = '';
    const Probe = () => { search = useLocation().search; return null; };
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <MemoryRouter initialEntries={['/jobs/days/2026-12-02?location=mars,us']}>
          <Routes><Route path="/jobs/days/:day" element={<><Review day="2026-12-02" /><Probe /></>} /></Routes>
        </MemoryRouter>
      </SWRConfig>,
    );
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    fireEvent.click(within(menu('Location: US')).getByRole('checkbox', { name: 'Worldwide' }));
    await waitFor(() => expect(new URLSearchParams(search).get('location')!.split(',').sort()).toEqual(['mars', 'us', 'worldwide']));
  });

  it('page actions sit in the filter row, before Group by company', async () => {
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <MemoryRouter initialEntries={['/jobs/days/2026-12-02']}>
          <Routes><Route path="/jobs/days/:day" element={<Review day="2026-12-02" actions={<button type="button">More actions</button>} />} /></Routes>
        </MemoryRouter>
      </SWRConfig>,
    );
    await screen.findByRole('link', { name: 'Senior Backend Engineer' });
    const rowEl = screen.getByRole('button', { name: 'Posted: Any' }).parentElement!.parentElement!;
    const actions = within(rowEl).getByRole('button', { name: 'More actions' });
    expect(actions.compareDocumentPosition(within(rowEl).getByRole('checkbox', { name: 'Group by company' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
