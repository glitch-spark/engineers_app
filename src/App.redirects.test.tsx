// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from './App';
import { ApiError } from './api/client';

// Phase 2: old pages redirect into Jobs. Staff (not admin) so RoleGuard must let /jobs through.
const api = vi.hoisted(() => ({ getJobApplyRun: vi.fn(), getScrapeDay: vi.fn(), syncJobDay: vi.fn(), listJobRows: vi.fn() }));
vi.mock('./api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('./auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'staff' }, ready: true }) }));
vi.mock('./components/AppShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}
vi.mock('./pages/Jobs', () => ({ default: Where }));
vi.mock('./pages/Generated', () => ({ default: Where }));
vi.mock('./pages/SharedPrompts', () => ({ default: Where }));

window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never; // the Toaster
const counts = (c: Record<string, number> = {}) => ({ runId: 'r1', minMatch: 80, items: [], counts: { ready: 0, tailored: 0, ready_to_apply: 0, applied: 0, hidden: 0, ...c } });
beforeEach(() => {
  localStorage.clear(); // To review remembers filters per browser
  api.getScrapeDay.mockResolvedValue({ toReview: 0 });
  api.syncJobDay.mockResolvedValue({ runId: 'r1', added: 0, status: 'done' });
  api.listJobRows.mockResolvedValue(counts());
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const at = async (url: string) => {
  render(<MemoryRouter initialEntries={[url]}><App /></MemoryRouter>);
  return (await screen.findByTestId('where')).textContent;
};

describe('phase 2 redirects', () => {
  it('/jobs/days/:day -> that day\'s Review when it has jobs to review', async () => {
    api.getScrapeDay.mockResolvedValue({ toReview: 3 });
    expect(await at('/jobs/days/2026-12-05')).toBe('/jobs?step=review&day=2026-12-05');
    expect(api.syncJobDay).not.toHaveBeenCalled();
  });

  it('/jobs/days/:day with nothing to review -> the day as a filter on the first non-empty step (synced first), else Review', async () => {
    api.listJobRows.mockResolvedValue(counts({ tailored: 2, applied: 1 }));
    expect(await at('/jobs/days/2026-12-05')).toBe('/jobs?step=prepare&day=2026-12-05');
    expect(api.syncJobDay).toHaveBeenCalledWith('2026-12-05');
    expect(api.listJobRows).toHaveBeenCalledWith('2026-12-05', 'ready', 'r1');
    cleanup();
    api.listJobRows.mockResolvedValue(counts({ ready_to_apply: 1 }));
    expect(await at('/jobs/days/2026-12-05')).toBe('/jobs?step=ready-to-apply&day=2026-12-05');
    cleanup();
    api.listJobRows.mockResolvedValue(counts());
    expect(await at('/jobs/days/2026-12-05')).toBe('/jobs?step=review&day=2026-12-05');
    cleanup();
    api.syncJobDay.mockResolvedValue({ runId: null, added: 0, status: null }); // past retention
    expect(await at('/jobs/days/2026-10-01')).toBe('/jobs?step=review&day=2026-10-01');
    cleanup();
    api.getScrapeDay.mockRejectedValue(new Error('bad day')); // a failed lookup: an error with Retry, not a silent guess
    render(<MemoryRouter initialEntries={['/jobs/days/nope']}><App /></MemoryRouter>);
    expect(within(await screen.findByRole('alert')).getByText("Couldn't open this link")).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
  });

  it('/jobs/days/all -> the days list; an explicit ?step= is kept with the day', async () => {
    expect(await at('/jobs/days/all')).toBe('/jobs');
    cleanup();
    expect(await at('/jobs/days/all?step=applied')).toBe('/jobs');
    cleanup();
    expect(await at('/jobs/days/2026-12-05?step=applied')).toBe('/jobs?step=applied&day=2026-12-05');
  });

  it('/job-applies -> /jobs; /job-applies/:runId -> its day (as /jobs/days/:day), else /jobs', async () => {
    expect(await at('/job-applies')).toBe('/jobs');
    cleanup();
    api.getJobApplyRun.mockResolvedValueOnce({ id: 'r1', sourceDay: '2026-12-05' });
    api.listJobRows.mockResolvedValue(counts({ applied: 1 }));
    expect(await at('/job-applies/r1')).toBe('/jobs?step=applied&day=2026-12-05');
    expect(api.getJobApplyRun).toHaveBeenCalledWith('r1');
    cleanup();
    api.getJobApplyRun.mockResolvedValueOnce({ id: 'r2', sourceDay: null }); // a legacy sheet run
    expect(await at('/job-applies/r2')).toBe('/jobs');
    cleanup();
    api.getJobApplyRun.mockRejectedValueOnce(new ApiError(404, null, 'Not Found')); // expired / deleted
    expect(await at('/job-applies/r3')).toBe('/jobs');
  });

  it('a day without a scrape (manual jobs only) still opens its first step with work', async () => {
    api.getScrapeDay.mockResolvedValue(null);
    api.listJobRows.mockResolvedValue(counts({ ready: 4 }));
    expect(await at('/jobs/days/2026-12-11')).toBe('/jobs?step=ready&day=2026-12-11');
  });

  it('an old link shows a loading state while it looks the day up, then an error with Retry and a way back when that fails', async () => {
    let fail!: (e: unknown) => void;
    api.getJobApplyRun.mockReturnValueOnce(new Promise((_, rej) => { fail = rej; }));
    render(<MemoryRouter initialEntries={['/job-applies/r9']}><App /></MemoryRouter>);
    expect((await screen.findByRole('status')).textContent).toMatch(/Opening/);
    fail(new TypeError('Failed to fetch'));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't open this link")).toBeTruthy();
    expect(within(alert).getByRole('link', { name: 'Go to Job pipeline' }).getAttribute('href')).toBe('/jobs');
    api.getJobApplyRun.mockResolvedValueOnce({ id: 'r9', sourceDay: '2026-12-05' });
    api.getScrapeDay.mockResolvedValue({ toReview: 2 });
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect((await screen.findByTestId('where')).textContent).toBe('/jobs?step=review&day=2026-12-05');
  });

  it('/job-scraper* (old Job scraper page, any tab or filters) -> the days list', async () => {
    for (const url of ['/job-scraper', '/job-scraper?tab=days', '/job-scraper?tab=all&site=dice&run=r1', '/job-scraper?tab=sites&days=14']) {
      expect(await at(url)).toBe('/jobs');
      cleanup();
    }
  });

  it('/job-scraper/days/:day -> that day on Review', async () => {
    expect(await at('/job-scraper/days/2026-12-04')).toBe('/jobs?step=review&day=2026-12-04');
  });

  it('/resume/generated keeps working (Tailor resume\'s Generated resumes tab)', async () => {
    expect(await at('/resume/generated')).toBe('/resume/generated');
  });

  it('/preferences (the old Prompts tab) -> Profiles › Shared prompts, reachable by staff', async () => {
    expect(await at('/preferences')).toBe('/accounts/shared-prompts');
  });

  it('/accounts/shared-prompts is its own page, not a profile id', async () => {
    expect(await at('/accounts/shared-prompts')).toBe('/accounts/shared-prompts');
  });
});
