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
const PAGE = { jobs: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0, hasNext: false, hasPrev: false } };
const TEAM = { filters: { role: 'backend', workMode: 'remote' }, by: 'Puma', at: '2026-12-02T12:12:00+00:00', canEdit: false };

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
  api.getTeamFilters.mockResolvedValue(TEAM);
  api.putTeamFilters.mockImplementation(async (filters: Record<string, string>) => ({ ...TEAM, filters, canEdit: true }));
  api.getReviewPlan.mockResolvedValue({ plan: null, available: 0 });
  api.listReviewers.mockResolvedValue({ reviewers: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('To review team filters', () => {
  it('a reviewer lists with the team filters, even when the link carries other ones, and sees who set them', async () => {
    renderAt('/jobs/days/2026-12-02?role=frontend&q=acme');
    await waitFor(() => expect(lastParams().role).toBe('backend'));
    expect(lastParams().workMode).toBe('remote');
    expect(lastParams().q).toBe('acme'); // search stays personal
    expect(await screen.findByText(/Filters set by Puma/)).toBeTruthy();
  });

  it("a reviewer can open a team filter to read it but can't change it", async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /^Role: Backend/ }));
    const menu = screen.getByRole('dialog', { name: 'Role' });
    expect(within(menu).getByText('Set by Puma for the team')).toBeTruthy();
    const box = within(menu).getByRole('checkbox', { name: 'Backend' }) as HTMLInputElement;
    expect(box.matches(':disabled')).toBe(true); // through the read-only fieldset
    expect(api.putTeamFilters).not.toHaveBeenCalled();
  });

  it("a lead's change is saved for the team and the list follows", async () => {
    auth.user = { id: 'u9', role: 'staff', canLeadReview: true };
    api.getTeamFilters.mockResolvedValue({ ...TEAM, canEdit: true });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /^Role: Backend/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Role' })).getByRole('checkbox', { name: 'Frontend' }));
    await waitFor(() => expect(api.putTeamFilters).toHaveBeenCalledTimes(1));
    expect(api.putTeamFilters.mock.calls[0][0]).toMatchObject({ role: 'backend,frontend', workMode: 'remote' });
    await waitFor(() => expect(lastParams().role).toBe('backend,frontend'));
    expect(screen.getByText(/Your filter changes apply to the whole team/)).toBeTruthy();
  });

  it('a server without team filters (404) keeps everyone on their own filters, with no error', async () => {
    const { ApiError } = await import('../../api/client');
    api.getTeamFilters.mockRejectedValue(new ApiError(404, { detail: 'Not Found' }));
    renderAt('/jobs/days/2026-12-02?role=frontend');
    await waitFor(() => expect(lastParams().role).toBe('frontend'));
    expect(screen.queryByText(/team filters/i)).toBeNull();
    expect(screen.queryByText(/Filters set by/)).toBeNull();
  });

  it('when the team filters fail to load, the list still works and says so with Retry', async () => {
    api.getTeamFilters.mockRejectedValue(new Error('offline'));
    renderAt('/jobs/days/2026-12-02?role=frontend');
    await waitFor(() => expect(lastParams().role).toBe('frontend'));
    expect(await screen.findByText(/Couldn.t load the team filters/)).toBeTruthy();
    api.getTeamFilters.mockResolvedValue(TEAM);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(lastParams().role).toBe('backend'));
  });
});
