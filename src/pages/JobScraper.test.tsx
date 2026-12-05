// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({ listScrapedJobs: vi.fn(), getScraperStatus: vi.fn(), getScraperSummary: vi.fn(), listScrapeDays: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ user: { id: 'u1', role: 'admin' } as { id: string; role: string } }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));

import JobScraper from './JobScraper';
import { RoleGuard } from '../auth/RoleGuard';

const SUMMARY = {
  days: 7, since: '2026-11-23',
  sites: [
    { site: 'dice', seen: 10, new: 4, le1k: 2, unknown: 1 },
    { site: 'indeed', seen: 5, new: 1, le1k: 0, unknown: 3 },
  ],
  totals: { jobs: 15, new: 5, le1k: 2, unknown: 4 },
};

function Loc() {
  return <div data-testid="loc">{useLocation().search}</div>;
}

function renderAt(url = '/job-scraper') {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}>
        <Loc />
        <Routes>
          <Route path="/dashboard" element={<div>Dashboard page</div>} />
          <Route path="/job-scraper" element={<RoleGuard><JobScraper /></RoleGuard>} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  auth.user = { id: 'u1', role: 'admin' };
  api.listScrapedJobs.mockResolvedValue({ jobs: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1, hasNext: false, hasPrev: false } });
  api.getScraperSummary.mockResolvedValue(SUMMARY);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('JobScraper', () => {
  it('Days is the default; run controls sit above the tabs; All jobs replaces Runs and Jobs', async () => {
    api.getScraperStatus.mockResolvedValue({ online: true, lastSeenAt: null, version: null, busy: false, sizeFillRunning: false, sizeFillStartedAt: null, activeRun: null, nextScheduledAt: null, schedule: { enabled: false, time: '07:00', timezone: 'UTC', sites: ['all'] } });
    api.listScrapeDays.mockResolvedValue([]);
    renderAt();
    expect(screen.getByRole('tab', { name: 'Days' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText(/No days yet/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Run now: all sites' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Runs' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Jobs' })).toBeNull();
    cleanup();
    renderAt('/job-scraper?tab=all');
    expect(screen.getByRole('tab', { name: 'All jobs' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Sites' })).toBeTruthy();
    expect(await screen.findByText('No jobs match these filters.')).toBeTruthy();
  });

  it('clicking a site row opens All jobs filtered to that site', async () => {
    renderAt('/job-scraper?tab=sites');
    fireEvent.click(await screen.findByText('dice'));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toContain('tab=all'));
    expect(screen.getByTestId('loc').textContent).toContain('site=dice');
    expect(screen.getByRole('tab', { name: 'All jobs' }).getAttribute('aria-selected')).toBe('true');
  });

  it('staff user can open the page (no redirect)', async () => {
    auth.user = { id: 'u2', role: 'staff' };
    renderAt('/job-scraper?tab=sites');
    expect(await screen.findByText('dice')).toBeTruthy();
    expect(screen.queryByText('Dashboard page')).toBeNull();
  });

  it('summary failure shows an error message, not a spinner', async () => {
    api.getScraperSummary.mockRejectedValue(new Error('boom'));
    renderAt('/job-scraper?tab=sites');
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });
});
