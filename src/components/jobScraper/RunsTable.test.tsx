// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import type { ScrapeRun, ScrapeRunRow, SiteProgress } from '../../api/endpoints';
import { RunsTable } from './RunsTable';
import RunDetail from './RunDetail';

const api = vi.hoisted(() => ({ getScrapeRun: vi.fn(), cancelScrapeRun: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
const row = (over: Partial<ScrapeRunRow> = {}): ScrapeRunRow => ({
  ...run(), totals: { found: 10, new: 4, duplicate: 2, possibleDuplicate: 0, invalid: 0, le1k: 2 }, durationSeconds: 125, ...over,
});
const wrap = (ui: React.ReactNode) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><MemoryRouter>{ui}</MemoryRouter></SWRConfig>,
);

describe('RunsTable', () => {
  it('run row shows window', () => {
    wrap(<RunsTable runs={[row({ ageDays: 3 }), row({ id: 'r2', ageDays: 1 }), row({ id: 'r3', ageDays: null })]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('Window')).toBeTruthy();
    expect(screen.getByText('3 days')).toBeTruthy();
    expect(screen.getByText('1 day')).toBeTruthy();
  });

  it('renders trigger, sites and totals', () => {
    wrap(<RunsTable runs={[row(), row({ id: 'r2', trigger: 'manual', requestedBy: 'u1', sites: ['dice'] })]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('Schedule')).toBeTruthy();
    expect(screen.getByText('Run now')).toBeTruthy();
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByText('dice')).toBeTruthy();
    expect(screen.getAllByText('10').length).toBe(2);
    expect(screen.getAllByText('2m 5s').length).toBe(2);
  });

  it('shows requester name; active all run shows done count only', () => {
    wrap(<RunsTable runs={[
      row({ id: 'r2', trigger: 'manual', requestedByName: 'Ann', sites: ['all'] }),
      row({ id: 'r3', status: 'running', perSite: [site('dice'), site('indeed', { status: 'running' })] }),
    ]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('Run now (Ann)')).toBeTruthy();
    expect(screen.getByText('1 done')).toBeTruthy();
  });

  it('stopped run shows its reason', () => {
    wrap(<RunsTable runs={[row({ status: 'stopped', stopReason: 'indeed failed' })]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('stopped')).toBeTruthy();
    expect(screen.getByText('indeed failed')).toBeTruthy();
  });

  it('Enter on a row selects it', () => {
    const onSelect = vi.fn();
    wrap(<RunsTable runs={[row()]} loading={false} onSelect={onSelect} />);
    fireEvent.keyDown(screen.getByText('Schedule').closest('tr') as HTMLElement, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('r1');
  });

  it('queued all-sites run shows All, not 0 / 0', () => {
    wrap(<RunsTable runs={[row({ status: 'queued', perSite: [] })]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('All')).toBeTruthy();
  });

  it('several picked sites show done / picked, even while queued', () => {
    wrap(<RunsTable runs={[
      row({ id: 'q', status: 'queued', sites: ['dice', 'jobicy', 'lever'], perSite: [] }),
    ]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('0 / 3')).toBeTruthy();
  });

  it('row click selects the run', () => {
    const onSelect = vi.fn();
    wrap(<RunsTable runs={[row()]} loading={false} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('Schedule'));
    expect(onSelect).toHaveBeenCalledWith('r1');
  });
});

describe('limits', () => {
  it('runs table shows limits count', () => {
    const perSite = [site('dice', { limits: ['page limit (200)', 'newest 100'] }), site('indeed', { limits: ['cap'] })];
    wrap(<RunsTable runs={[row({ perSite })]} loading={false} onSelect={() => {}} />);
    expect(screen.getByText('· 3 limits')).toBeTruthy();
  });

  it('run detail shows limit reasons', async () => {
    api.getScrapeRun.mockResolvedValue(run({ perSite: [site('dice', { limits: ['page limit (200)'] })] }));
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('limit hit')).toBeTruthy();
    expect(screen.getByText('page limit (200)')).toBeTruthy();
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

  it('view jobs link carries the run id', async () => {
    api.getScrapeRun.mockResolvedValue(run());
    wrap(<RunDetail runId="r1" onClose={() => {}} onChanged={() => {}} />);
    const a = await screen.findByRole('link', { name: 'View jobs' });
    expect(a.getAttribute('href')).toBe('/job-scraper?tab=jobs&run=r1');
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
});
