// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { notify } from '../lib/notify';
import Jobs, { defaultReviewDay } from './Jobs';

const api = vi.hoisted(() => ({
  listJobDays: vi.fn(), syncJobs: vi.fn(), syncJobDay: vi.fn(), getScrapeDay: vi.fn(), getJobsSettings: vi.fn(), listAccounts: vi.fn(),
  listJobAppliesResumeModels: vi.fn(), previewJobSheet: vi.fn(), importJobSheet: vi.fn(), previewManualImport: vi.fn(), importManualJobs: vi.fn(),
  getTeamFilters: vi.fn(), listDayJobs: vi.fn(), getBadSites: vi.fn(), getBadCompanies: vi.fn(), getReviewPlan: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: auth.role } }) }));
vi.mock('../components/jobScraper/ScraperControls', () => ({
  default: () => <p>scraper panel</p>,
}));
// Like the real DayReview: the Day picker sits at the start of its filter row; an approve refreshes the day's info.
vi.mock('../components/jobScraper/DayReview', async () => {
  const { useSWRConfig } = await import('swr');
  return {
    default: ({ day, onApproved, onReviewCount, actions, leading, discard }: { day: string; onApproved?: () => void; onReviewCount?: (n: number | undefined) => void; actions?: ReactNode; leading?: ReactNode; discard: { onDirty: (d: boolean) => void } }) => {
      const { mutate } = useSWRConfig();
      return <>
        <div data-testid="filter-row">{leading}{actions}</div>
        <button type="button" onClick={() => onReviewCount?.(7)}>filter the list</button>
        <button type="button" onClick={() => discard.onDirty(true)}>edit the open job</button>
        <button type="button" onClick={() => { void mutate(['job-scraper-day', day]); onApproved?.(); }}>review body {day}</button>
      </>;
    },
  };
});
// The Approved step's list reports its total (the pill follows it).
vi.mock('../components/jobs/ApprovedList', async () => {
  const { useEffect } = await import('react');
  return {
    default: ({ day, onCount }: { day: string; onCount?: (n: number) => void }) => {
      useEffect(() => { onCount?.(3); }, [onCount]);
      return <p>approved body {day}</p>;
    },
  };
});
// Like the real table, it reports the counts of its response (the tab pills come from it).
const tableCounts = vi.hoisted(() => ({ value: { ready: 5, tailored: 4, ready_to_apply: 2, applied: 3, hidden: 0 } }));
vi.mock('../components/jobs/StepTable', async () => {
  const { useEffect } = await import('react');
  return {
    default: ({ step, leading, ...p }: { step: string; day: string; profile: string; leading?: ReactNode; resumeModel: { value: string; onChange: (id: string) => void }; onCounts?: (c: unknown) => void; discard?: { onDirty: (d: boolean) => void } }) => {
      const { onCounts } = p;
      useEffect(() => { onCounts?.(tableCounts.value); }, [onCounts]);
      return <>{leading}<button type="button" onClick={() => p.discard?.onDirty(true)}>panel edit</button><p>table {step}</p><button type="button" onClick={() => p.resumeModel.onChange('luna')}>model {p.resumeModel.value}</button><p data-testid="table-props">{JSON.stringify({ day: p.day, profile: p.profile })}</p></>;
    },
  };
});
vi.mock('../components/jobs/SettingsDrawer', () => ({ default: ({ open }: { open: boolean }) => (open ? <p>drawer open</p> : null) }));

const jobDay = (day: string, toReview: number, mine = { ready: 0, tailored: 0, ready_to_apply: 0, applied: 0 }) => ({
  day, scrape: null, newJobs: 100, approved: 4, skipped: 3, toReview, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 }, mine,
});
const info = (day: string, toReview: number) => ({ ...jobDay(day, toReview), proposed: 5, mine: undefined });
let search = '';
function Probe() { search = useLocation().search; return null; }
const renderAt = (url = '/jobs') => render(
  <StrictMode>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/jobs" element={<><Jobs /><Probe /></>} /></Routes>
      </MemoryRouter>
    </SWRConfig>
  </StrictMode>,
);
const selected = () => screen.getByRole('tab', { selected: true }).textContent;
const props = () => JSON.parse(screen.getByTestId('table-props').textContent ?? '{}');
const params = () => Object.fromEntries(new URLSearchParams(search));

beforeEach(() => {
  localStorage.clear(); // To review remembers filters per browser
  // newest first: the 8th has nothing left to review, the 7th has
  api.listJobDays.mockResolvedValue([jobDay('2026-12-08', 0, { ready: 1, tailored: 1, ready_to_apply: 1, applied: 0 }), jobDay('2026-12-07', 12), jobDay('2026-12-06', 2)]);
  api.syncJobs.mockResolvedValue({ added: 0 });
  api.syncJobDay.mockResolvedValue({ runId: 'r1', added: 0, status: 'done' });
  api.getScrapeDay.mockImplementation(async (d: string) => info(d, d === '2026-12-07' ? 12 : d === '2026-12-06' ? 2 : 0));
  api.getJobsSettings.mockResolvedValue({ accountIds: ['a1'], minMatch: 80 });
  api.listAccounts.mockResolvedValue({ accounts: [{ _id: 'a1', name: 'Ana' }, { _id: 'a2', name: 'Raj' }] });
  api.listJobAppliesResumeModels.mockResolvedValue({ defaultId: 'haiku', models: [{ id: 'luna', label: 'GPT-6 Luna' }, { id: 'haiku', label: 'Claude Haiku 5.5' }] });
  api.getReviewPlan.mockResolvedValue({ plan: null, available: 0 });
  api.getBadSites.mockResolvedValue({ sites: [{ site: 'dice.com', on: true }, { site: 'talent.com', on: false }] });
  api.getBadCompanies.mockResolvedValue({ companies: [{ name: 'Indeed', on: true }, { name: 'Turing', on: true }] });
  api.getTeamFilters.mockResolvedValue({ filters: { band: 'unknown', workMode: 'remote' }, by: 'Puma', at: null, canEdit: true });
  // the To review count under the team's filters: 4 on the 7th, 1 on the 6th
  api.listDayJobs.mockImplementation(async (d: string) => ({
    jobs: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0, hasNext: false, hasPrev: false },
    reviewCounts: { new: d === '2026-12-07' ? 4 : 1, proposed: 0, approved: 0, skipped: 0, all: 9 },
  }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); auth.role = 'staff'; });

describe('defaultReviewDay', () => {
  it('is the newest day with jobs to review, else the newest day; null while loading', () => {
    expect(defaultReviewDay([jobDay('2026-12-08', 0), jobDay('2026-12-07', 3)] as never, false)).toBe('2026-12-07');
    expect(defaultReviewDay([jobDay('2026-12-08', 0)] as never, false)).toBe('2026-12-08');
    expect(defaultReviewDay(undefined, false)).toBeNull();
    expect(defaultReviewDay(undefined, true)).toMatch(/^\d{4}-\d{2}-\d{2}$/); // the days list failed: today
  });
});

describe('Jobs pipeline', () => {
  it('/jobs is the days list only (no step tabs); a row opens that day on its first step with work', async () => {
    renderAt();
    expect((await screen.findAllByRole('columnheader')).map((h) => h.textContent))
      .toEqual(['Day', 'Scraped', 'To review', 'Approved', 'To tailor', 'To prepare', 'To apply', 'Applied', 'Skipped', '']);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(3); // one tab stop per row: the day link (Open is only a visual hint)
    const dayLink = screen.getByText('Dec 6, 2026').closest('a') as HTMLElement; // 2 to review
    expect(dayLink.className).toContain('after:inset-0'); // stretched over the row: a click anywhere on it lands here
    fireEvent.click(dayLink);
    expect(await screen.findByText('review body 2026-12-06')).toBeTruthy();
    expect(params()).toEqual({ day: '2026-12-06' });
    expect(screen.getByRole('heading', { level: 1, name: /^Dec 6, 2026/ })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.replace(/[\d,]+$/, '').trim()))
      .toEqual(['To review', 'Approved', 'To tailor', 'To prepare', 'To apply', 'Applied']);
    expect(selected()).toMatch(/^To review/);
    fireEvent.click(screen.getByRole('link', { name: 'Back to all days' }));
    expect(await screen.findByRole('columnheader', { name: 'Scraped' })).toBeTruthy();
    expect(params()).toEqual({});
    fireEvent.click(screen.getByText('Dec 8, 2026').closest('a') as HTMLElement); // nothing to review, 1 to tailor
    expect(await screen.findByText('table ready')).toBeTruthy();
    expect(props().day).toBe('2026-12-08');
    expect(selected()).toMatch(/^To tailor/);
  });

  it('a table step is always one day: no Day filter (Profile only); without ?day= or for /jobs?step=all-jobs it goes to the days list', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await screen.findByText('table ready');
    expect(screen.queryByRole('button', { name: /^Day:/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Profile:/ })).toBeTruthy();
    cleanup();
    for (const url of ['/jobs?step=ready', '/jobs?step=applied', '/jobs?step=prepare']) {
      renderAt(url);
      expect(await screen.findByRole('columnheader', { name: 'Scraped' })).toBeTruthy();
      expect(params()).toEqual({});
      cleanup();
    }
  });

  it('Review without ?day= opens the newest day with jobs to review; the header names the day, the pill is its count, a back button returns', async () => {
    renderAt('/jobs?step=review');
    await screen.findByText('review body 2026-12-07');
    expect(screen.getByRole('heading', { level: 1, name: /^Dec 7, 2026/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Previous day|Next day/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To review 12/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('link', { name: 'Back to all days' }));
    expect(await screen.findByRole('columnheader', { name: 'Scraped' })).toBeTruthy();
    expect(params()).toEqual({});
  });

  it('the To review pill follows the list on To review, and on every other step counts the day under the team filters', async () => {
    renderAt('/jobs?step=review&day=2026-12-07');
    fireEvent.click(await screen.findByRole('button', { name: 'filter the list' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To review 7$/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /^To tailor/ }));
    await screen.findByText('table ready');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To review 4$/ })).toBeTruthy());
    const [day, sent] = api.listDayJobs.mock.calls.at(-1)!;
    expect(day).toBe('2026-12-07');
    expect(sent).toMatchObject({ review: 'new', size: 'unknown', workMode: 'remote', limit: '1' });
    fireEvent.click(screen.getByRole('tab', { name: /^Approved/ }));
    await screen.findByText('approved body 2026-12-07');
    expect(screen.getByRole('tab', { name: /^To review 4$/ })).toBeTruthy();
  });

  it("every step but To review shows the team's filters, locked, so the To review count can be read", async () => {
    renderAt('/jobs?step=ready&day=2026-12-07');
    await screen.findByText('table ready');
    const row = await screen.findByRole('group', { name: 'Team filters' });
    expect(within(row).getByText(/set on To review/)).toBeTruthy();
    expect(within(row).getByRole('button', { name: /^Size: Unknown/ })).toBeTruthy();
    expect(within(row).getByRole('button', { name: /^Work mode: Remote/ })).toBeTruthy();
    expect(await within(row).findByRole('button', { name: /^Bad sites: 1 on/ })).toBeTruthy();
    expect(await within(row).findByRole('button', { name: /^Bad companies: 2 on/ })).toBeTruthy();
    expect(within(row).queryByLabelText('Search')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Approved/ }));
    await screen.findByText('approved body 2026-12-07');
    expect(screen.getByRole('group', { name: 'Team filters' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^To review/ }));
    await screen.findByText('review body 2026-12-07');
    expect(screen.queryByRole('group', { name: 'Team filters' })).toBeNull();
  });

  it("the other steps' To review pill counts your own links while you have some left, like To review", async () => {
    const plan = (left: number) => ({ plan: { startedBy: 'Puma', startedAt: null, unassigned: 3,
      people: [{ id: 'u1', name: 'Me', number: 5, assigned: 5, done: 5 - left, left }] }, available: 8 });
    api.getReviewPlan.mockResolvedValue(plan(2));
    renderAt('/jobs?step=ready&day=2026-12-07');
    await screen.findByText('table ready');
    await waitFor(() => expect(api.listDayJobs.mock.calls.at(-1)![1]).toMatchObject({ assignee: 'me', review: 'new' }));
    cleanup();
    api.listDayJobs.mockClear();
    api.getReviewPlan.mockResolvedValue(plan(0));
    renderAt('/jobs?step=ready&day=2026-12-07');
    await screen.findByText('table ready');
    await waitFor(() => expect(api.listDayJobs).toHaveBeenCalled());
    expect(api.listDayJobs.mock.calls.at(-1)![1].assignee).toBeUndefined();
  });

  it("a table step's To review pill is the day on screen, not the newest day with work", async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await screen.findByText('table ready');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To review 1$/ })).toBeTruthy());
    expect(api.listDayJobs.mock.calls.every(([d]) => d === '2026-12-06')).toBe(true);
  });

  it("without the team count (it failed) a step's pill is the day's total", async () => {
    api.listDayJobs.mockRejectedValue(new Error('boom'));
    renderAt('/jobs?step=ready&day=2026-12-07');
    await screen.findByText('table ready');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To review 12$/ })).toBeTruthy());
  });

  it("the Approved step sits between To review and To tailor; its pill is the day's count, then the list's", async () => {
    renderAt('/jobs?step=review&day=2026-12-07');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Approved 5/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /^Approved/ }));
    expect(await screen.findByText('approved body 2026-12-07')).toBeTruthy();
    expect(params()).toEqual({ step: 'approved', day: '2026-12-07' });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Approved 3$/ })).toBeTruthy());
  });

  it('?step=approved without a day opens the newest day with work, like To review', async () => {
    renderAt('/jobs?step=approved');
    expect(await screen.findByText('approved body 2026-12-07')).toBeTruthy();
  });

  it('Review: an older day from a link works too', async () => {
    renderAt('/jobs?step=review&day=2026-10-01');
    expect(await screen.findByText('review body 2026-10-01')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: /^Oct 1, 2026/ })).toBeTruthy();
  });

  it('Review: ⋯ next to the picker imports into the picked day; Export filtered… stays in More actions', async () => {
    renderAt('/jobs?step=review');
    await screen.findByText('review body 2026-12-07');
    fireEvent.click(screen.getByRole('button', { name: 'Add jobs' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'From another sheet…' }));
    expect(await screen.findByRole('dialog', { name: 'Import jobs from a sheet' })).toBeTruthy();
    expect(screen.getByText('into Dec 7, 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Export filtered…' })).toBeTruthy();
  });

  it('Add jobs lists "From team manual sheet" first, each item with its subtitle', async () => {
    renderAt('/jobs?step=review');
    await screen.findByText('review body 2026-12-07');
    fireEvent.click(screen.getByRole('button', { name: 'Add jobs' }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual(['From team manual sheet', 'From another sheet…']);
    const hint = (i: HTMLElement) => document.getElementById(i.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(hint(items[0])).toBe("Team sheet's new rows, on To review");
    expect(hint(items[1])).toBe('New rows on To review, to approve');
  });

  it('From team manual sheet adds into the viewed day, syncs, and "Show manual jobs" sets Source, on To review', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: 'https://s', tabs: ['Jobs'], openRows: 2 });
    api.importManualJobs.mockResolvedValue({ imported: 2, duplicate: 0, skipped: 0, detailsQueued: 2, remaining: 0, tab: 'Jobs', sheetUrl: 'https://s', day: '2026-12-06' });
    const action = vi.spyOn(notify, 'action').mockImplementation(() => '');
    renderAt('/jobs?step=review&day=2026-12-06&site=dice&review=approved');
    await screen.findByText('review body 2026-12-06');
    fireEvent.click(screen.getByRole('button', { name: 'Add jobs' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'From team manual sheet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 jobs' }));
    await waitFor(() => expect(api.importManualJobs).toHaveBeenCalledWith('2026-12-06'));
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledWith('2026-12-06')); // a duplicate of an approved job arrives approved
    act(() => action.mock.calls[0][2]());
    // the added jobs are not approved: the Show pick goes back to its default, To review
    await waitFor(() => expect(params()).toMatchObject({ step: 'review', day: '2026-12-06', source: 'manual' }));
    expect(params().site).toBeUndefined();
    expect(params().review).toBeUndefined();
  });

  it('an import brings the jobs in and refreshes', async () => {
    api.previewJobSheet.mockResolvedValue({ title: 'T', total: 5, withDescription: 1, urlOnly: 4, links: 5, duplicates: 0 });
    api.importJobSheet.mockResolvedValue({ added: 5, skipped: 0, day: '2026-12-07' });
    vi.spyOn(notify, 'success').mockImplementation(() => '');
    renderAt('/jobs?step=review');
    await screen.findByText('review body 2026-12-07');
    fireEvent.click(screen.getByRole('button', { name: 'Add jobs' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'From another sheet…' }));
    fireEvent.change(await screen.findByLabelText('Google Sheet link'), { target: { value: 'https://docs.google.com/spreadsheets/d/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import 5 jobs' }));
    await waitFor(() => expect(api.importJobSheet).toHaveBeenCalledWith('2026-12-07', expect.any(FormData)));
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledWith('2026-12-07'));
  });

  it('opening the page syncs every retained day once (StrictMode); an approve syncs the review day', async () => {
    renderAt('/jobs?step=review');
    fireEvent.click(await screen.findByText('review body 2026-12-07'));
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledWith('2026-12-07'));
    expect(api.syncJobs).toHaveBeenCalledTimes(1);
  });

  it('a failed page sync says so and the page still works', async () => {
    api.syncJobs.mockRejectedValue(new Error('down'));
    renderAt('/jobs?step=review');
    expect(await screen.findByText(/Couldn't bring in newly approved jobs: down/)).toBeTruthy();
    expect(screen.getByText('review body 2026-12-07')).toBeTruthy();
  });

  it('steps 2-5 are one day\'s, counts come from the table, and ?step=&day= is linkable', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    expect(await screen.findByText('table ready')).toBeTruthy();
    expect(props()).toEqual({ day: '2026-12-06', profile: '' });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To tailor 5/ })).toBeTruthy());
    expect(screen.getByRole('tab', { name: /^To prepare 4/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^To apply 2/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Applied 3/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^To prepare/ }));
    expect(await screen.findByText('table tailored')).toBeTruthy(); // the API's name for To prepare
    expect(params()).toEqual({ step: 'prepare', day: '2026-12-06' });
    fireEvent.click(screen.getByRole('tab', { name: /^To apply/ }));
    expect(await screen.findByText('table ready_to_apply')).toBeTruthy();
    expect(params()).toEqual({ step: 'ready-to-apply', day: '2026-12-06' });
  });

  it('on Review the step pills come from the days list (no extra counts call)', async () => {
    renderAt('/jobs?step=review&day=2026-12-08');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To prepare 1/ })).toBeTruthy());
    expect(screen.getByRole('tab', { name: /^To apply 1/ })).toBeTruthy();
  });

  it('the day scope carries over to To review', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await screen.findByText('table ready');
    expect(props().day).toBe('2026-12-06');
    fireEvent.click(screen.getByRole('tab', { name: /^To review/ }));
    expect(await screen.findByText('review body 2026-12-06')).toBeTruthy();
  });

  it('the Profile dropdown lists only the selected profiles and filters the table', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await screen.findByText('table ready');
    fireEvent.click(screen.getByRole('button', { name: /Profile:\s*All/ }));
    expect(screen.queryByLabelText('Raj')).toBeNull();
    fireEvent.click(screen.getByLabelText('Ana'));
    await waitFor(() => expect(props().profile).toBe('a1'));
  });

  it('a picked resume model lasts across steps and is back to the default after a reload', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    fireEvent.click(await screen.findByRole('button', { name: 'model haiku' }));
    expect(await screen.findByRole('button', { name: 'model luna' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^To prepare/ }));
    await screen.findByText('table tailored');
    expect(screen.getByRole('button', { name: 'model luna' })).toBeTruthy();
    cleanup();
    renderAt('/jobs?step=ready&day=2026-12-06');
    expect(await screen.findByRole('button', { name: 'model haiku' })).toBeTruthy();
  });

  it('the settings bar shows only on To tailor; Change… opens the drawer', async () => {
    for (const step of ['prepare', 'ready-to-apply', 'applied']) {
      cleanup();
      renderAt(`/jobs?step=${step}&day=2026-12-06`);
      await screen.findByText(/^table /);
      expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull();
    }
    cleanup();
    renderAt('/jobs?step=ready&day=2026-12-06');
    expect(await screen.findByText('Working as 1 of 2 profiles')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByText('drawer open')).toBeTruthy();
  });

  it('old links land on the new places: ?step=all-jobs and ?tab=all go to the days list, ?step=tailored to To prepare', async () => {
    for (const url of ['/jobs?step=all-jobs', '/jobs?tab=all&site=dice']) {
      renderAt(url);
      expect(await screen.findByRole('columnheader', { name: 'Scraped' })).toBeTruthy();
      expect(params()).toEqual({});
      expect(screen.queryByRole('tab')).toBeNull();
      cleanup();
    }
    renderAt('/jobs?step=tailored&day=2026-12-06');
    expect(await screen.findByText('table tailored')).toBeTruthy();
    expect(params()).toEqual({ step: 'prepare', day: '2026-12-06' });
  });

  it('unsaved panel edits: a step switch and the back button ask "Discard changes?" first', async () => {
    renderAt('/jobs?step=review');
    fireEvent.click(await screen.findByRole('button', { name: 'edit the open job' }));
    fireEvent.click(screen.getByRole('tab', { name: /^To tailor/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Cancel' }));
    expect(selected()).toMatch(/^To review/);
    fireEvent.click(screen.getByRole('link', { name: 'Back to all days' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('columnheader', { name: 'Scraped' })).toBeTruthy();
  });

  it('Add jobs sits with ⋯ at the row end, on the same button style', async () => {
    renderAt('/jobs?step=review');
    await screen.findByText('review body 2026-12-07');
    const add = screen.getByRole('button', { name: 'Add jobs' });
    const more = screen.getByRole('button', { name: 'More actions' });
    expect(add.className.startsWith(more.className)).toBe(true);
    expect(add.nextElementSibling).toBe(more);
  });

  it('steps 2-5: with unsaved panel work, a Profile filter change asks first', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await screen.findByText('table ready');
    fireEvent.click(screen.getByRole('button', { name: 'panel edit' }));
    fireEvent.click(screen.getByRole('button', { name: /Profile:\s*All/ }));
    fireEvent.click(screen.getByLabelText('Ana'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Cancel' }));
    expect(props().profile).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Profile:\s*All/ }));
    fireEvent.click(screen.getByLabelText('Ana'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(props().profile).toBe('a1'));
  });

  it('step pills never go blank while a step loads', async () => {
    renderAt('/jobs?step=ready&day=2026-12-06');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To prepare 4/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /^Applied/ }));
    expect(screen.getByRole('tab', { name: /^To prepare 4/ })).toBeTruthy(); // same filters: the last counts stay
  });

  it("on Review the step pills are the day's live counts (all profiles): a table's fresher counts win, an approve refreshes them; a muted note says so under a Profile filter", async () => {
    renderAt('/jobs?step=ready&day=2026-12-08');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To prepare 4/ })).toBeTruthy()); // the table's
    fireEvent.click(screen.getByRole('tab', { name: /^To review/ }));
    // the days list was loaded before the table answered (e.g. before a Tailor all finished): the table's counts stay
    expect(screen.getByRole('tab', { name: /^To tailor 5$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^To prepare 4$/ })).toBeTruthy();
    api.listJobDays.mockResolvedValue([jobDay('2026-12-08', 0, { ready: 1, tailored: 2, ready_to_apply: 1, applied: 0 }), jobDay('2026-12-07', 11)]);
    fireEvent.click(await screen.findByText('review body 2026-12-08'));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To prepare 2/ })).toBeTruthy());
    expect(screen.queryByText('Step counts: all profiles, all days')).toBeNull();
    cleanup();
    renderAt('/jobs?step=ready&day=2026-12-08');
    await screen.findByText('table ready');
    fireEvent.click(screen.getByRole('button', { name: /Profile:\s*All/ }));
    fireEvent.click(screen.getByLabelText('Ana'));
    fireEvent.click(screen.getByRole('tab', { name: /^To review/ }));
    expect(await screen.findByText('Step counts: all profiles')).toBeTruthy();
  });

  it('switching steps reads the days list again, so pills fed by it are fresh', async () => {
    renderAt('/jobs?step=review&day=2026-12-08');
    await screen.findByText('review body 2026-12-08');
    const before = api.listJobDays.mock.calls.length;
    api.listJobDays.mockResolvedValue([jobDay('2026-12-08', 0, { ready: 0, tailored: 27, ready_to_apply: 0, applied: 2 }), jobDay('2026-12-07', 12)]);
    fireEvent.click(screen.getByRole('tab', { name: /^Approved/ }));
    await waitFor(() => expect(api.listJobDays.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^To prepare 27$/ })).toBeTruthy());
    expect(screen.getByRole('tab', { name: /^To tailor 0$/ })).toBeTruthy();
  });

  it('a failed page sync is not retried in a loop', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.syncJobs.mockRejectedValue(new Error('down'));
    renderAt();
    await screen.findByText(/Couldn't bring in newly approved jobs/);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(api.syncJobs).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('header: Scraper for everyone (staff too), no ⋯ More', async () => {
    renderAt();
    await screen.findByRole('columnheader', { name: 'Scraped' });
    expect(screen.queryByRole('button', { name: '⋯ More' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Scraper' }));
    expect(await screen.findByText('scraper panel')).toBeTruthy();
  });
});
