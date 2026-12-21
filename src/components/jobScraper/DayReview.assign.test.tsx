// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import DayReview from './DayReview';
import { useDiscardGuard } from './useDiscardGuard';

function Review(props: Omit<Parameters<typeof DayReview>[0], 'discard'>) {
  const d = useDiscardGuard();
  return <><DayReview {...props} discard={d} />{d.dialog}</>;
}

const api = vi.hoisted(() => ({
  getScrapeDay: vi.fn(), listDayJobs: vi.fn(), reviewDayJobs: vi.fn(), getScraperSummary: vi.fn(), getScraperSettings: vi.fn(),
  getDayGroups: vi.fn(), getScrapedJob: vi.fn(), getTeamFilters: vi.fn(), putTeamFilters: vi.fn(), getReviewPlan: vi.fn(), listReviewers: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { id: 'u1', role: 'staff', canLeadReview: false } }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const DAY = { day: '2026-12-02', newJobs: 10, approved: 0, skipped: 0, toReview: 10, scrape: null, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 } };
const job = (id: string, assignee: string | null, assigneeName: string | null) => ({
  id, url: `https://x/${id}`, title: `Job ${id}`, company: 'Acme', companySize: null, sizeBand: 'unknown', role: 'backend', location: 'Remote',
  postedAt: null, firstSeenAt: '2026-12-02T07:00:00', sites: [], possibleDuplicate: false, manual: false, addedBy: '', exportedAt: null, applied: false,
  details: 'done', detailsError: null, review: 'new', reviewBy: null, reviewAt: null, assignee, assigneeName, facts: null,
});
const PAGE = {
  jobs: [job('a', 'u1', 'Me Myself'), job('b', 'u2', 'Andrew A')],
  pagination: { page: 1, limit: 25, total: 2, totalPages: 1, hasNext: false, hasPrev: false },
  assigneeCounts: { u1: 40, u2: 100, none: 38 },
};
const PLAN = {
  plan: {
    startedBy: 'Puma', startedAt: '2026-12-02T12:00:00Z', unassigned: 38,
    people: [{ id: 'u2', name: 'Andrew A', number: 100, assigned: 100, done: 34, left: 66 }, { id: 'u1', name: 'Me Myself', number: 40, assigned: 40, done: 5, left: 35 }],
  },
  available: 178,
};

const renderAt = (url = '/jobs/days/2026-12-02') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/jobs/days/:day" element={<Review day="2026-12-02" />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);
const lastParams = () => api.listDayJobs.mock.calls.at(-1)![1] as Record<string, string>;

beforeEach(() => {
  localStorage.clear();
  auth.user = { id: 'u1', role: 'staff', canLeadReview: false };
  api.getScrapeDay.mockResolvedValue(DAY);
  api.listDayJobs.mockResolvedValue(PAGE);
  api.getScraperSettings.mockResolvedValue({ sheet: { sheetUrl: '', manualSheetUrl: '' }, serviceAccount: null });
  api.getDayGroups.mockResolvedValue({ groups: [] });
  api.getTeamFilters.mockResolvedValue({ filters: {}, by: 'Puma', at: null, canEdit: false });
  api.getReviewPlan.mockResolvedValue(PLAN);
  api.listReviewers.mockResolvedValue({ reviewers: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('To review assignments', () => {
  it('someone with links that day starts on their own list', async () => {
    renderAt();
    await waitFor(() => expect(lastParams().assignee).toBe('me'));
    expect(await screen.findByRole('button', { name: 'Assigned to: Me' })).toBeTruthy();
  });

  it('Assigned to lists everyone, me, unassigned and each reviewer with counts', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Assigned to: Me' }));
    const menu = screen.getByRole('dialog', { name: 'Assigned to' });
    expect(within(menu).getAllByRole('radio').map((r) => r.closest('label')!.textContent))
      .toEqual(['Everyone 178', 'Me 40', 'Unassigned 38', 'Andrew A 100']);
    fireEvent.click(within(menu).getByRole('radio', { name: /^Everyone/ }));
    await waitFor(() => expect(lastParams().assignee).toBeUndefined());
  });

  it('the progress strip shows done/assigned per reviewer; a name picks their list', async () => {
    renderAt();
    const strip = await screen.findByRole('group', { name: 'Reviewers' });
    expect(within(strip).getAllByRole('button').map((b) => b.textContent)).toEqual(['Andrew A34/100', 'You5/40', 'Unassigned38']);
    fireEvent.click(within(strip).getByRole('button', { name: /^Andrew A/ }));
    await waitFor(() => expect(lastParams().assignee).toBe('u2'));
    expect(within(strip).getByRole('button', { name: /^Andrew A/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it("rows say whose they are when the list isn't one person's", async () => {
    renderAt('/jobs/days/2026-12-02?assignee=all');
    expect(await screen.findByText(/for Andrew A/)).toBeTruthy();
    expect(screen.getByText(/for Me Myself/)).toBeTruthy();
  });

  it('only a review lead has Reviewers…, which opens the hand-out panel', async () => {
    renderAt();
    await screen.findByRole('group', { name: 'Reviewers' });
    expect(screen.queryByRole('button', { name: 'Reviewers…' })).toBeNull();
    cleanup();
    auth.user = { id: 'u9', role: 'staff', canLeadReview: true };
    api.listReviewers.mockResolvedValue({ reviewers: [{ id: 'u2', name: 'Andrew A' }] });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewers…' }));
    expect(await screen.findByLabelText('Andrew A')).toBeTruthy();
    expect(screen.getByText(/178 to review under these filters/)).toBeTruthy();
  });

  it("a reviewer's Approve waits for the final check, and says so", async () => {
    api.reviewDayJobs.mockResolvedValue({ updated: 1, status: 'proposed' });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Job a' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('1 job approved · waiting for the final check'));
    const row = screen.getByRole('link', { name: 'Job a' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('✓ Approved · awaiting check')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Undo Job a' })).toBeTruthy();
  });

  it("a lead's Approve goes straight to To tailor", async () => {
    auth.user = { id: 'u9', role: 'staff', canLeadReview: true };
    api.reviewDayJobs.mockResolvedValue({ updated: 1, status: 'approved' });
    renderAt('/jobs/days/2026-12-02?assignee=all');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Job a' }));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('1 job approved · on To tailor'));
  });

  it('Show is To review, Skipped or All (Approved has its own step)', async () => {
    api.listDayJobs.mockResolvedValue({ ...PAGE, reviewCounts: { new: 2, proposed: 1, approved: 3, skipped: 4, all: 10 } });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Show: To review' }));
    expect(within(screen.getByRole('dialog', { name: 'Show' })).getAllByRole('radio').map((r) => r.closest('label')!.textContent))
      .toEqual(['To review 2', 'Skipped 4', 'All 10']);
  });

  it("a reviewer can't undo a job that is already on To tailor", async () => {
    api.listDayJobs.mockResolvedValue({ ...PAGE, jobs: [{ ...job('a', 'u1', 'Me Myself'), review: 'approved', reviewBy: 'Puma' }] });
    renderAt('/jobs/days/2026-12-02?review=all');
    const row = (await screen.findByRole('link', { name: 'Job a' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('✓ Approved')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: 'Undo Job a' })).toBeNull();
  });

  it('against an older server (no lead flag, no stored status) an approved row keeps Undo, as before', async () => {
    auth.user = { id: 'u1', role: 'staff' } as typeof auth.user;
    api.reviewDayJobs.mockResolvedValue({ updated: 1 });
    renderAt('/jobs/days/2026-12-02?assignee=all');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Job a' }));
    const row = screen.getByRole('link', { name: 'Job a' }).closest('tr') as HTMLElement;
    await waitFor(() => expect(within(row).getByText('✓ Approved')).toBeTruthy());
    expect(within(row).getByRole('button', { name: 'Undo Job a' })).toBeTruthy();
  });

  it("once someone's links are all done, the list starts on everyone's (the rest of the day)", async () => {
    api.getReviewPlan.mockResolvedValue({ ...PLAN, plan: { ...PLAN.plan, people: [PLAN.plan.people[0], { ...PLAN.plan.people[1], done: 40, left: 0 }] } });
    renderAt();
    await screen.findByRole('link', { name: 'Job a' });
    await waitFor(() => expect(lastParams().assignee).toBeUndefined());
    expect(screen.queryByRole('button', { name: 'Assigned to: Me' })).toBeNull();
  });

  it('a pick of Me stays, even when those links are done', async () => {
    api.getReviewPlan.mockResolvedValue({ ...PLAN, plan: { ...PLAN.plan, people: [PLAN.plan.people[0], { ...PLAN.plan.people[1], done: 40, left: 0 }] } });
    renderAt('/jobs/days/2026-12-02?assignee=me');
    await waitFor(() => expect(lastParams().assignee).toBe('me'));
  });

  it('a day without a hand-out has no strip and starts on everyone', async () => {
    api.getReviewPlan.mockResolvedValue({ plan: null, available: 2 });
    renderAt();
    await screen.findByRole('link', { name: 'Job a' });
    expect(lastParams().assignee).toBeUndefined();
    expect(screen.queryByRole('group', { name: 'Reviewers' })).toBeNull();
  });
});
