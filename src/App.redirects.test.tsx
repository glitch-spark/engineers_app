// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from './App';

// Phase 2: old pages redirect into Jobs. Staff (not admin) so RoleGuard must let /jobs through.
const api = vi.hoisted(() => ({ getJobApplyRun: vi.fn() }));
vi.mock('./api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('./auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'staff' }, ready: true }) }));
vi.mock('./components/AppShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}
vi.mock('./pages/Jobs', () => ({ default: Where }));
vi.mock('./pages/JobsDay', () => ({ default: Where }));
vi.mock('./pages/Generated', () => ({ default: Where }));
vi.mock('./pages/SharedPrompts', () => ({ default: Where }));

window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never; // the Toaster
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const at = async (url: string) => {
  render(<MemoryRouter initialEntries={[url]}><App /></MemoryRouter>);
  return (await screen.findByTestId('where')).textContent;
};

describe('phase 2 redirects', () => {
  it('/job-applies and /job-applies/:runId -> /jobs/days/{sourceDay}, else /jobs', async () => {
    expect(await at('/job-applies')).toBe('/jobs');
    cleanup();
    api.getJobApplyRun.mockResolvedValueOnce({ id: 'r1', sourceDay: '2026-12-05' });
    expect(await at('/job-applies/r1')).toBe('/jobs/days/2026-12-05');
    expect(api.getJobApplyRun).toHaveBeenCalledWith('r1');
    cleanup();
    api.getJobApplyRun.mockResolvedValueOnce({ id: 'r2', sourceDay: null }); // a legacy sheet run
    expect(await at('/job-applies/r2')).toBe('/jobs');
    cleanup();
    api.getJobApplyRun.mockRejectedValueOnce(new Error('gone')); // expired / deleted
    expect(await at('/job-applies/r3')).toBe('/jobs');
  });

  it('/resume -> /jobs', async () => {
    expect(await at('/resume')).toBe('/jobs');
  });

  it('/job-scraper (old Job scraper page) -> /jobs?tab=all keeping its filters; ?tab=sites -> /jobs', async () => {
    expect(await at('/job-scraper')).toBe('/jobs?tab=all');
    cleanup();
    expect(await at('/job-scraper?tab=days')).toBe('/jobs?tab=all');
    cleanup();
    expect(await at('/job-scraper?tab=all&site=dice&run=r1')).toBe('/jobs?tab=all&site=dice&run=r1');
    cleanup();
    expect(await at('/job-scraper?tab=sites&days=14')).toBe('/jobs');
  });

  it('/job-scraper/days/:day -> /jobs/days/:day', async () => {
    expect(await at('/job-scraper/days/2026-12-04')).toBe('/jobs/days/2026-12-04');
  });

  it('/resume/generated keeps working (the full list behind Jobs › More › Older resumes)', async () => {
    expect(await at('/resume/generated')).toBe('/resume/generated');
  });

  it('/preferences (the old Prompts tab) -> Profiles › Shared prompts, reachable by staff', async () => {
    expect(await at('/preferences')).toBe('/accounts/shared-prompts');
  });

  it('/accounts/shared-prompts is its own page, not a profile id', async () => {
    expect(await at('/accounts/shared-prompts')).toBe('/accounts/shared-prompts');
  });
});
