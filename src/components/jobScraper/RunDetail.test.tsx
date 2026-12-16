// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import type { ScrapeRun, SiteProgress } from '../../api/endpoints';
import RunDetail from './RunDetail';

const api = vi.hoisted(() => ({ getScrapeRun: vi.fn(), cancelScrapeRun: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => { cleanup(); vi.clearAllMocks(); auth.role = 'admin'; });

const site = (s: string, over: Partial<SiteProgress> = {}): SiteProgress => ({
  site: s, status: 'done' as const, found: 5, new: 2, duplicate: 1, possibleDuplicate: 0, invalid: 0, le1k: 1,
  error: null, startedAt: null, finishedAt: null, ...over,
});
const run = (over: Partial<ScrapeRun> = {}): ScrapeRun => ({
  id: 'r1', trigger: 'schedule', requestedBy: null, sites: ['all'], status: 'done', scheduledFor: null, claimedAt: null,
  startedAt: '2026-11-30T10:00:00', finishedAt: null, lastProgressAt: null, cancelRequested: false,
  perSite: [site('dice'), site('indeed', { status: 'failed', error: 'blocked by captcha' })], stopReason: null,
  createdAt: '2026-11-30T09:59:00', ageDays: null, ...over,
});
const wrap = (ui: React.ReactNode) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><MemoryRouter>{ui}</MemoryRouter></SWRConfig>,
);

describe('limits', () => {
  it('run detail shows limit reasons', async () => {
    api.getScrapeRun.mockResolvedValue(run({ perSite: [site('dice', { limits: ['page limit (200)'] })] }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('limit hit')).toBeTruthy();
    expect(screen.getByText('page limit (200)')).toBeTruthy();
  });

  it('agent exclusions show as a note, not a limit', async () => {
    api.getScrapeRun.mockResolvedValue(run({ perSite: [site('dice', { excluded: { remote: 2, role: 1 } })] }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Agent filter excluded 3 (remote 2, role 1)')).toBeTruthy();
    expect(screen.queryByText('limit hit')).toBeNull();
  });
});

describe('RunDetail', () => {
  it('shows the window sentence', async () => {
    api.getScrapeRun.mockResolvedValue(run({ ageDays: 3 }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Jobs posted in the last 3 days')).toBeTruthy();
  });

  it('detail lists per-site errors', async () => {
    api.getScrapeRun.mockResolvedValue(run());
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('blocked by captcha')).toBeTruthy();
    expect(screen.getByText('dice')).toBeTruthy();
  });

  it('queued run explains it is waiting for the scraper', async () => {
    api.getScrapeRun.mockResolvedValue(run({ status: 'queued', perSite: [] }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/Waiting for the scraper to pick up this run/)).toBeTruthy();
  });

  it('cancel shown only while active', async () => {
    api.getScrapeRun.mockResolvedValue(run({ status: 'running' }));
    api.cancelScrapeRun.mockResolvedValue({});
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel run' }));
    await waitFor(() => expect(api.cancelScrapeRun).toHaveBeenCalledWith('r1'));
    cleanup();
    api.getScrapeRun.mockResolvedValue(run());
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByText('blocked by captcha');
    expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull();
  });

  it('everyone who may run the scraper (canRun, as in the panel) gets Cancel run, not only admins', async () => {
    auth.role = 'interview_manager';
    api.getScrapeRun.mockResolvedValue(run({ status: 'running' }));
    wrap(<RunDetail runId="r1" canRun onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Cancel run' })).toBeTruthy();
  });

  it('a failed load shows an error with Retry', async () => {
    api.getScrapeRun.mockRejectedValue(new Error('down'));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load this run");
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('staff never get Cancel run, even while active', async () => {
    auth.role = 'staff';
    api.getScrapeRun.mockResolvedValue(run({ status: 'running' }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByText('blocked by captcha');
    expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull();
  });
});
