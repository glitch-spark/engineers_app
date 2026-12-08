// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { SWRConfig } from 'swr';
import DayPage from './DayPage';

const api = vi.hoisted(() => ({ getScrapeDay: vi.fn(), listDayJobs: vi.fn(), reviewDayJobs: vi.fn(), getScraperSummary: vi.fn(), getScraperSettings: vi.fn(), exportScrapedJobs: vi.fn(), getScrapeRun: vi.fn(), getDayGroups: vi.fn(), getDaySites: vi.fn(), getScrapedJob: vi.fn() }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const DAY = {
  day: '2026-12-02', newJobs: 1338, approved: 412, skipped: 866, toReview: 60,
  scrape: { status: 'done', sitesDone: 24, sitesTotal: 24, limits: ['dice: page cap', 'indeed: 1000 cap'], runIds: ['r2'], startedAt: '2026-12-02T04:00:00', finishedAt: '2026-12-02T08:12:00' },
  applied: { people: 3, jobs: 188 }, ai: { readings: 171, costUsd: 0.42 },
};
const job = (id: string, title: string, extra: object = {}) => ({
  id, url: `https://x/${id}`, title, company: 'Akuity', companySize: '11-50', sizeBand: 'le1k', role: 'backend', location: '',
  postedAt: '2026-12-02T06:00:00', firstSeenAt: '2026-12-02T07:00:00', sites: [{ site: 'himalayas', firstSeenAt: '2026-12-02T07:00:00' }],
  possibleDuplicate: false, manual: false, addedBy: '', exportedAt: null, applied: false, details: 'done', detailsError: null,
  review: 'new', reviewBy: null, reviewAt: null,
  facts: { workMode: 'remote', locations: ['US'], workAuth: 'unknown', clearance: 'none', seniority: 'senior', minYears: 5, source: 'rules' },
  ...extra,
});
const PAGE = {
  jobs: [job('j1', 'Senior Backend Engineer'), job('j2', 'Platform Engineer', { review: 'skipped', reviewBy: 'duplicate of 2026-11-30' })],
  pagination: { page: 1, limit: 25, total: 2, totalPages: 1, hasNext: false, hasPrev: false },
};

const GROUP_JOB = job('g1', 'Acme Group Role', { company: 'Acme' });

beforeEach(() => {
  api.getScrapeDay.mockResolvedValue(DAY);
  api.listDayJobs.mockResolvedValue(PAGE);
  api.reviewDayJobs.mockResolvedValue({ updated: 1 });
  api.getScraperSettings.mockResolvedValue({ sheet: { sheetUrl: 'https://s', manualSheetUrl: '' }, serviceAccount: null });
  api.exportScrapedJobs.mockResolvedValue({ count: 3, added: 0, remaining: 0, tab: '2026-12-02', sheetTitle: 'M', sheetUrl: 'https://s', serviceAccount: null });
  api.getScrapeRun.mockResolvedValue({ id: 'r2', trigger: 'manual', requestedBy: null, sites: ['a'], status: 'done', scheduledFor: null, claimedAt: null, startedAt: '2026-12-02T04:00:00', finishedAt: null, lastProgressAt: null, cancelRequested: false, createdAt: '2026-12-02T04:00:00', perSite: [], ageDays: null });
  api.getDayGroups.mockResolvedValue({ groups: [{ companyKey: 'acme', company: 'Acme', count: 6, titles: 2, toReview: 6 }] });
  api.getDaySites.mockResolvedValue({ sites: [] });
  api.getScrapedJob.mockImplementation(async (id: string) => ({ ...[...PAGE.jobs, GROUP_JOB].find((j) => j.id === id), day: '2026-12-02', description: '', edits: {}, suspectCompany: false, site: 'himalayas', sameCompanyToday: 1 }));
  api.getScraperSummary.mockResolvedValue({ days: 7, since: '', sites: [{ site: 'himalayas' }], totals: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function GoDay() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/job-scraper/days/2026-12-01')}>go to 12-01</button>;
}
const renderAt = (url = '/job-scraper/days/2026-12-02') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/job-scraper/days/:day" element={<><DayPage /><GoDay /></>} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);
const lastParams = () => api.listDayJobs.mock.calls.at(-1)![1] as Record<string, string>;

describe('DayPage', () => {
  it('header: status, sites, duration, folded limits, sheet tab', async () => {
    renderAt();
    expect(await screen.findByText('scrape done')).toBeTruthy();
    expect(screen.getByText(/24 sites · 4 h 12 m · 1,338 new · 171 reads · \$0\.42/)).toBeTruthy();
    expect(screen.queryByText('dice: page cap')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /2 limits/ }));
    expect(screen.getByText('dice: page cap')).toBeTruthy();
    expect(screen.getByText(/Sheet tab: auto-updated/)).toBeTruthy();
  });

  it('defaults: To review, clearance-required hidden, page 1', async () => {
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    expect(api.listDayJobs.mock.calls[0][0]).toBe('2026-12-02');
    expect(lastParams()).toMatchObject({ review: 'new', hideClearance: 'true', page: '1', dup: 'hide' });
    expect((screen.getByRole('checkbox', { name: 'Hide clearance required' }) as HTMLInputElement).checked).toBe(true);
  });

  it('tabs show counts and set review', async () => {
    renderAt();
    expect(await screen.findByRole('tablist', { name: 'Review status' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show:/ })).toBeNull();
    fireEvent.click(await screen.findByRole('tab', { name: 'Approved 412' }));
    await waitFor(() => expect(lastParams().review).toBe('approved'));
    fireEvent.click(screen.getByRole('tab', { name: 'Skipped 866' }));
    await waitFor(() => expect(lastParams().review).toBe('skipped'));
    fireEvent.click(screen.getByRole('tab', { name: 'All 1,338' }));
    await waitFor(() => expect(lastParams().review).toBeUndefined());
    fireEvent.click(screen.getByRole('tab', { name: 'To review 60' }));
    await waitFor(() => expect(lastParams().review).toBe('new'));
  });

  it('posted presets map to posted=, custom sends the dates', async () => {
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    for (const [label, value] of [['24 h', '24h'], ['3 d', '3d'], ['7 d', '7d'], ['30 d', '30d'], ['60 d', '60d']]) {
      fireEvent.click(screen.getByRole('radio', { name: label }));
      await waitFor(() => expect(lastParams().posted).toBe(value));
    }
    fireEvent.click(screen.getByRole('radio', { name: 'custom' }));
    fireEvent.change(screen.getByLabelText('Posted from'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ posted: 'custom', postedFrom: '2026-11-01' }));
  });

  it('unticking clearance sends hideClearance=false', async () => {
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide clearance required' }));
    await waitFor(() => expect(lastParams().hideClearance).toBe('false'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide US-citizens-only' }));
    await waitFor(() => expect(lastParams().hideCitizensOnly).toBe('true'));
  });

  it('changing a filter resets paging', async () => {
    renderAt('/job-scraper/days/2026-12-02?page=3');
    await screen.findByText('Senior Backend Engineer');
    expect(lastParams().page).toBe('3');
    fireEvent.click(screen.getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ posted: '7d', page: '1' }));
  });

  it('Approve / Skip the selection posts ids', async () => {
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    const approve = screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(approve);
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'approved', ids: ['j1'] }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenLastCalledWith('2026-12-02', { status: 'skipped', ids: ['j1', 'j2'] }));
  });

  it('row action reviews one job', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Skip Senior Backend Engineer' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'skipped', ids: ['j1'] }));
  });

  it('"all matching" posts the filters as strings after confirming', async () => {
    renderAt('/job-scraper/days/2026-12-02?posted=3d&workMode=remote,hybrid&page=2');
    await screen.findByText('Senior Backend Engineer');
    fireEvent.click(screen.getByRole('button', { name: 'Approve all 2 matching' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve 2 jobs' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalled());
    const [day, body] = api.reviewDayJobs.mock.calls[0];
    expect(day).toBe('2026-12-02');
    expect(body.status).toBe('approved');
    expect(body.ids).toBeUndefined();
    expect(body.filters).toMatchObject({ review: 'new', posted: '3d', workMode: 'remote,hybrid', hideClearance: 'true', dup: 'hide' });
    expect(body.filters.page).toBeUndefined();
    expect(body.filters.limit).toBeUndefined();
    expect(Object.values(body.filters).every((v) => typeof v === 'string')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Skip all 2 matching' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip 2 jobs' }));
    await waitFor(() => expect(api.reviewDayJobs.mock.calls.at(-1)![1].status).toBe('skipped'));
  });

  it('shows tags, review status, the duplicate label ', async () => {
    renderAt();
    const r1 = (await screen.findByText('Senior Backend Engineer')).closest('tr') as HTMLElement;
    expect(r1.textContent).toContain('Remote · US');
    expect(r1.textContent).toContain('5+ yrs');
    const r2 = screen.getByText('Platform Engineer').closest('tr') as HTMLElement;
    expect(r2.textContent).toContain('skipped');
    expect(r2.textContent).toContain('duplicate of 2026-11-30');
  });

  it('Start Job Applies shows the approved count and links with ?day=', async () => {
    renderAt();
    const link = await screen.findByRole('link', { name: 'Start Job Applies (412 approved)' });
    expect(link.getAttribute('href')).toBe('/job-applies?day=2026-12-02');
  });

  it('Start Job Applies is disabled with a tooltip when nothing is approved', async () => {
    api.getScrapeDay.mockResolvedValue({ ...DAY, approved: 0 });
    renderAt();
    const btn = (await screen.findByRole('button', { name: 'Start Job Applies (0 approved)' })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toMatch(/Approve/);
  });

  it('bad day shows the error', async () => {
    api.getScrapeDay.mockRejectedValue(new Error('day must be a valid YYYY-MM-DD date'));
    api.listDayJobs.mockRejectedValue(new Error('Invalid day'));
    renderAt('/job-scraper/days/2026-13-45');
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(/valid|Invalid/);
  });

  it('all-matching buttons wait for the current filters\' data and then show its count', async () => {
    renderAt();
    await screen.findByText('Senior Backend Engineer');
    let resolve: (v: unknown) => void = () => {};
    api.listDayJobs.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    fireEvent.click(screen.getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams().posted).toBe('7d'));
    expect((screen.getByRole('button', { name: /Approve all .* matching/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Skip all .* matching/ }) as HTMLButtonElement).disabled).toBe(true);
    resolve({ ...PAGE, pagination: { ...PAGE.pagination, total: 5 } });
    const btn = await screen.findByRole('button', { name: 'Approve all 5 matching' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve 5 jobs' })).toBeTruthy();
  });

  it('selection clears when the day changes', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'go to 12-01' }));
    await waitFor(() => expect(api.listDayJobs.mock.calls.at(-1)![0]).toBe('2026-12-01'));
    await waitFor(() => expect(screen.getByText('0 selected')).toBeTruthy());
  });

  it('selection clears when filters change, even if changed back', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Senior Backend Engineer' }));
    fireEvent.click(screen.getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams().posted).toBe('7d'));
    fireEvent.click(screen.getByRole('radio', { name: '7 d' }));
    await waitFor(() => expect(lastParams().posted).toBeUndefined());
    await screen.findByText('Senior Backend Engineer');
    expect(screen.getByText('0 selected')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Select Senior Backend Engineer' }) as HTMLInputElement).checked).toBe(false);
  });

  it('ignores Jobs-tab-only params and hides all-matching on the All tab', async () => {
    renderAt('/job-scraper/days/2026-12-02?exported=yes&source=manual&run=r1&review=all');
    await screen.findByText('Senior Backend Engineer');
    const p = lastParams();
    expect(p.exported).toBeUndefined();
    expect(p.source).toBeUndefined();
    expect(p.run).toBeUndefined();
    expect(screen.queryByRole('button', { name: /all .* matching/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
  });

  it('Export filtered posts the day and the current filters as strings', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /Export filtered/ }));
    await waitFor(() => expect(api.exportScrapedJobs).toHaveBeenCalled());
    const body = api.exportScrapedJobs.mock.calls.at(-1)![0];
    expect(body).toMatchObject({ target: 'day', day: '2026-12-02', dryRun: true });
    expect(body.filters).toMatchObject({ review: 'new', hideClearance: 'true' });
    expect(body.filters.page).toBeUndefined();
    expect(Object.values(body.filters).every((v) => typeof v === 'string')).toBe(true);
  });

  it('run details open for the newest run; a picker switches runs', async () => {
    api.getScrapeDay.mockResolvedValue({ ...DAY, scrape: { ...DAY.scrape, runIds: ['r2', 'r1'] } });
    renderAt();
    expect(screen.queryByText('Run detail')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Run details/ }));
    await waitFor(() => expect(api.getScrapeRun).toHaveBeenCalledWith('r2'));
    expect(await screen.findByText('Run detail')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close/ }));
    fireEvent.change(screen.getByLabelText('Run'), { target: { value: 'r1' } });
    fireEvent.click(screen.getByRole('button', { name: /Run details/ }));
    await waitFor(() => expect(api.getScrapeRun).toHaveBeenCalledWith('r1'));
  });
});

describe('DayPage grouping', () => {
  it('on by default: list hides group members and group rows show', async () => {
    renderAt();
    expect(await screen.findByText('Acme · 6 jobs · 2 titles')).toBeTruthy();
    expect(lastParams().groups).toBe('hide');
    expect(api.getDayGroups.mock.calls.at(-1)![1].groups).toBeUndefined();
    expect(api.getDayGroups.mock.calls.at(-1)![1].page).toBeUndefined();
  });

  it('All tab has no group Skip all', async () => {
    renderAt('/job-scraper/days/2026-12-02?review=all');
    await screen.findByText('Acme · 6 jobs · 2 titles');
    expect(screen.queryByRole('button', { name: 'Skip all Acme' })).toBeNull();
  });

  it('toggle off: no groups param, no group rows', async () => {
    renderAt();
    await screen.findByText('Acme · 6 jobs · 2 titles');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Group by company' }));
    await waitFor(() => expect(lastParams().groups).toBeUndefined());
    await waitFor(() => expect(screen.queryByText('Acme · 6 jobs · 2 titles')).toBeNull());
  });
});

describe('DayPage day change', () => {
  it('closes the export modal', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /Export filtered/ }));
    expect(await screen.findByText('Export to master sheet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'go to 12-01' }));
    await waitFor(() => expect(screen.queryByText('Export to master sheet')).toBeNull());
  });

  it('closes run details', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /Run details/ }));
    expect(await screen.findByText('Run detail')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'go to 12-01' }));
    await waitFor(() => expect(screen.queryByText('Run detail')).toBeNull());
  });

  it('row click opens the review panel; J moves to the next row, Esc closes', async () => {
    renderAt();
    fireEvent.click((await screen.findByText('Senior Backend Engineer')).closest('tr')!);
    const panel = await screen.findByRole('complementary', { name: 'Job review' });
    await within(panel).findByText('Senior Backend Engineer');
    fireEvent.keyDown(window, { key: 'j' });
    await within(screen.getByRole('complementary', { name: 'Job review' })).findByText('Platform Engineer');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Job review' })).toBeNull());
  });

  it('S on the last row moves back to the previous row; the panel closes on a tab or day change', async () => {
    renderAt();
    fireEvent.click((await screen.findByText('Platform Engineer')).closest('tr')!);
    const panel = await screen.findByRole('complementary', { name: 'Job review' });
    await within(panel).findByText('Platform Engineer');
    fireEvent.keyDown(window, { key: 's' });
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'skipped', ids: ['j2'] }));
    await within(await screen.findByRole('complementary', { name: 'Job review' })).findByText('Senior Backend Engineer');
    fireEvent.click(screen.getByRole('tab', { name: /^Approved/ }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Job review' })).toBeNull());
  });

  it('the panel closes when another day is opened', async () => {
    renderAt();
    fireEvent.click((await screen.findByText('Senior Backend Engineer')).closest('tr')!);
    await screen.findByRole('complementary', { name: 'Job review' });
    fireEvent.click(screen.getByRole('button', { name: 'go to 12-01' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Job review' })).toBeNull());
  });

  it('a job in an expanded company group opens in the panel; J from the last group job goes to the first list job', async () => {
    api.listDayJobs.mockImplementation(async (_d: string, p: Record<string, string>) => (p.companyKey
      ? { ...PAGE, jobs: [GROUP_JOB] } : PAGE));
    renderAt();
    fireEvent.click(await screen.findByText('Acme · 6 jobs · 2 titles'));
    fireEvent.click((await screen.findByText('Acme Group Role')).closest('tr')!);
    const panel = await screen.findByRole('complementary', { name: 'Job review' });
    await within(panel).findByText('Acme Group Role');
    fireEvent.keyDown(window, { key: 'j' });
    await within(screen.getByRole('complementary', { name: 'Job review' })).findByText('Senior Backend Engineer');
  });
});
