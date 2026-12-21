// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  getProfileMetric: vi.fn(), getMetricsBenchmark: vi.fn(), getProfileMetrics: vi.fn(), getEvaluationTrend: vi.fn(), updateAccount: vi.fn(),
}));
vi.mock('../../api/endpoints', () => ({ ...api, ROUND_TYPES: ['intro', 'tech'] }));
let role = 'staff';
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me', role } }) }));
vi.mock('../../theme/useChartTheme', () => ({ useChartTheme: () => ({}) }));
vi.mock('../../theme/ThemeProvider', () => ({ useTheme: () => ({ theme: 'light' }) }));

import ProfileMetricsPanel from './ProfileMetricsPanel';

const seen = { search: '' };
function Probe() {
  seen.search = useLocation().search;
  return null;
}

const account = { _id: 'a1', name: 'Backend', createdBy: 'u7', createdAt: '2026-01-01T00:00:00', resumes: [], resumePrompts: [] };

function renderPanel(initial: string, acc: object = account) {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[initial]}>
        <ProfileMetricsPanel accountId="a1" account={acc} />
        <Probe />
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  localStorage.clear();
  role = 'staff';
  api.getProfileMetric.mockResolvedValue(new Promise(() => {})); // never settles: only the request matters
  api.getMetricsBenchmark.mockResolvedValue(new Promise(() => {}));
  api.getProfileMetrics.mockResolvedValue(new Promise(() => {}));
  api.getEvaluationTrend.mockResolvedValue({ points: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Overview range', () => {
  it('opens on the last 30 days, like the list', async () => {
    renderPanel('/accounts/a1');
    await waitFor(() => expect(api.getProfileMetric).toHaveBeenCalledWith('a1', { period: 'custom', date: expect.any(String), to: expect.any(String) }));
    expect((screen.getByLabelText('Date range') as HTMLSelectElement).value).toBe('last_30_days');
  });

  it('All time asks for period=all', async () => {
    renderPanel('/accounts/a1?range=all_time');
    await waitFor(() => expect(api.getProfileMetric).toHaveBeenCalledWith('a1', { period: 'all' }));
    expect(api.getMetricsBenchmark).toHaveBeenCalledWith({ period: 'all' });
    expect((screen.getByLabelText('Date range') as HTMLSelectElement).value).toBe('all_time');
  });

  it('reads a custom range from the URL next to the page\'s own tab key', async () => {
    renderPanel('/accounts/a1?range=custom&from=2026-10-01&to=2026-10-20');
    await waitFor(() =>
      expect(api.getProfileMetric).toHaveBeenCalledWith('a1', { period: 'custom', date: '2026-10-01', to: '2026-10-20' }));
    expect(api.getMetricsBenchmark).toHaveBeenCalledWith({ period: 'custom', date: '2026-10-01', to: '2026-10-20' });
  });

  it('writes a picked range to the URL and keeps the other keys', async () => {
    renderPanel('/accounts/a1?tab=overview');
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'last_month' } });
    await waitFor(() => expect(seen.search).toBe('?tab=overview&range=last_month'));
    await waitFor(() =>
      expect(api.getProfileMetric).toHaveBeenLastCalledWith('a1', expect.objectContaining({ period: 'month' })));
  });

  it('a bad range in the URL asks for nothing and shows the bar\'s error', async () => {
    renderPanel('/accounts/a1?range=custom&from=2026-02-31&to=2026-03-01');
    expect(screen.getByRole('alert').textContent).toBe('Pick both dates.');
    expect(api.getProfileMetric).not.toHaveBeenCalled();
    expect(api.getMetricsBenchmark).not.toHaveBeenCalled();
  });

  it('an unknown range is the last 30 days', async () => {
    renderPanel('/accounts/a1?range=nonsense');
    await waitFor(() => expect(api.getProfileMetric).toHaveBeenCalledWith('a1', expect.objectContaining({ period: 'custom' })));
  });
});

const stats = { profiles: 1, days: 30, bids: 212, decided: 0, bidsPerWeek: 49, interviewsPerWeek: 0, tailoredResumesPerWeek: 9, interviewsPerBid: 0, passRate: null, tailorScore: { avg: 74, n: 40 }, matchScore: { avg: null, n: 0 } };
const type = { done: 0, passed: 0, rejected: 0, passRate: null };
const metric = {
  accountId: 'a1', period: 'custom', label: 'Nov 22 – Dec 21', start: '2026-11-22', end: '2026-12-21', bids: 212, selfBids: 40, bidderBids: 172,
  interviews: 0, selfInterviews: 0, callerInterviews: 0, tailoredResumes: 40, compare: { this: stats, peers: null },
  rounds: { byType: { intro: type, tech: type }, awaiting: 0, scheduled: 0 },
  weekly: [{ week: '2026-12-14', selfBids: 10, bidderBids: 40, selfInterviews: 0, callerInterviews: 0, intro: 0, tech: 0, hiring: 0, panel: 0, final: 0 }],
  daily: [],
};
const alerts = (over = {}) => ({ alerts: { asOf: '2026-12-21', allTailorScore: 75, noInterviews: [], noApplies: [], ...over }, rows: [] });
const quiet = { accountId: 'a1', name: 'Backend', bids: 4, tailored: 2, tailorScore: { avg: 74, n: 2 }, idleDays: 19 };

describe('Overview', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    api.getProfileMetric.mockResolvedValue(metric);
    api.getProfileMetrics.mockResolvedValue(alerts());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leads with the next step and its button, above the numbers', async () => {
    api.getProfileMetrics.mockResolvedValue(alerts({ noInterviews: [quiet] }));
    renderPanel('/accounts/a1');
    const step = await screen.findByRole('heading', { name: 'Next: add more bids' });
    expect(screen.getByRole('link', { name: 'Open Bidders' }).getAttribute('href')).toBe('/bidders');
    const results = await screen.findByRole('heading', { name: 'Results' });
    expect(step.compareDocumentPosition(results) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(api.getProfileMetrics).toHaveBeenCalledWith({ from: expect.any(String), to: expect.any(String) });
  });

  it('an admin reads the alerts of the profile\'s owner', async () => {
    role = 'admin';
    renderPanel('/accounts/a1');
    await waitFor(() => expect(api.getProfileMetrics).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u7' })));
  });

  it('nothing to fix: On track, without a button', async () => {
    renderPanel('/accounts/a1');
    expect(await screen.findByRole('heading', { name: 'On track' })).toBeTruthy();
  });

  it('an idle profile is archived right here', async () => {
    api.updateAccount.mockResolvedValue({});
    api.getProfileMetrics.mockResolvedValue(alerts({ noApplies: [{ accountId: 'a1', name: 'Backend', idleDays: 36 }] }));
    renderPanel('/accounts/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalledWith('a1', { archived: true }));
  });

  it('alerts that fail show no step, never "On track"; the numbers are still there', async () => {
    api.getProfileMetrics.mockRejectedValue(new Error('down'));
    renderPanel('/accounts/a1');
    expect(await screen.findByText('212')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Checking what to do next…')).toBeNull());
    expect(screen.queryByRole('heading', { name: /On track|^Next:/ })).toBeNull();
  });

  it('an archived profile has no next step', async () => {
    renderPanel('/accounts/a1', { ...account, archived: true });
    expect(await screen.findByText('212')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'On track' })).toBeNull();
    expect(api.getProfileMetrics).not.toHaveBeenCalled();
  });

  it('four numbers and the bids chart are open; the rest waits in "More numbers"', async () => {
    renderPanel('/accounts/a1');
    expect(await screen.findByText('212')).toBeTruthy();
    for (const title of ['Bids', 'Interviews', 'Interview rate', 'Resume score']) expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bids per week' })).toBeTruthy();
    const rest = [/^Interviews per week/, /^Rounds/, /^How it compares/, 'Interview score trend', 'Week by week'];
    for (const name of rest) expect(screen.queryByRole('heading', { name })).toBeNull();
    expect(api.getEvaluationTrend).not.toHaveBeenCalled();
    const more = screen.getByText('More numbers').closest('details')!;
    more.open = true;
    fireEvent(more, new Event('toggle'));
    for (const name of rest) expect(await screen.findByRole('heading', { name })).toBeTruthy();
  });
});
