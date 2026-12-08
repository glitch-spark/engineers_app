// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { ApiError } from '../../api/client';
import ScraperControls from './ScraperControls';

const api = vi.hoisted(() => ({ getScraperStatus: vi.fn(), startScrapeRun: vi.fn(), saveScraperSettings: vi.fn(), getScraperSettings: vi.fn(), cancelScrapeRun: vi.fn(), getScrapeRun: vi.fn(), listScrapeDays: vi.fn(), getScraperSummary: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify: toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); auth.role = 'admin'; });
beforeEach(() => { api.listScrapeDays.mockResolvedValue([]); });

const schedule = { enabled: true, time: '07:00', timezone: 'America/New_York', sites: ['all'] };
const status = (over = {}) => ({
  online: true, lastSeenAt: new Date(Date.now() - 12000).toISOString().replace('Z', ''), version: '1',
  busy: false, sizeFillRunning: false, sizeFillStartedAt: null, activeRun: null, schedule,
  nextScheduledAt: '2026-12-01T12:00:00', ...over,
});
const renderTab = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter><ScraperControls sites={['dice', 'indeed']} /></MemoryRouter>
    </SWRConfig>,
  );

describe('ScraperControls', () => {
  afterEach(() => { auth.role = 'admin'; });

  it('staff does not see Edit schedule', async () => {
    auth.role = 'staff';
    api.getScraperStatus.mockResolvedValue(status());
    renderTab();
    await screen.findByText(/Daily at/);
    expect(screen.queryByRole('button', { name: 'Edit schedule' })).toBeNull();
  });

  const sheet = (sheetUrl: string) => ({ sheet: { sheetUrl, manualSheetUrl: 'https://m' }, serviceAccount: null });

  it('staff does not see Sheet settings; admin does; nobody has the old Manual(Raw) import', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.getScraperSettings.mockResolvedValue(sheet('https://s'));
    auth.role = 'staff';
    renderTab();
    await screen.findByText(/Daily at/);
    expect(screen.queryByRole('button', { name: 'Sheet settings' })).toBeNull();
    cleanup();
    auth.role = 'admin';
    renderTab();
    expect(await screen.findByRole('button', { name: 'Sheet settings' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Import from Manual/ })).toBeNull();
  });

  it('active run: View run opens the detail, Cancel run confirms then cancels', async () => {
    api.getScraperStatus.mockResolvedValue(status({ activeRun: { id: 'r1', status: 'running', cancelRequested: false } }));
    api.getScraperSettings.mockResolvedValue(sheet('https://s'));
    api.getScrapeRun.mockResolvedValue({ id: 'r1', trigger: 'manual', requestedBy: null, sites: ['all'], status: 'running', scheduledFor: null, claimedAt: null, startedAt: '2026-12-02T04:00:00', finishedAt: null, lastProgressAt: null, cancelRequested: false, createdAt: '2026-12-02T04:00:00', perSite: [], stopReason: null, ageDays: null });
    api.cancelScrapeRun.mockResolvedValue({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'View run' }));
    expect(await screen.findByText('Run detail')).toBeTruthy();
    cleanup();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
    expect(api.cancelScrapeRun).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel run' }));
    await waitFor(() => expect(api.cancelScrapeRun).toHaveBeenCalledWith('r1'));
  });

  it('shows online and offline', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    renderTab();
    expect((await screen.findByText(/Online · last check-in 1\d s ago/)).textContent).toBeTruthy();
    cleanup();
    api.getScraperStatus.mockResolvedValue(status({ online: false }));
    renderTab();
    expect(await screen.findByText(/Offline since/)).toBeTruthy();
  });

  it('run now calls the API and disables while active', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run all sites' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(null));
    cleanup();
    api.getScraperStatus.mockResolvedValue(status({ activeRun: { id: 'r1', status: 'running' } }));
    renderTab();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run now: all sites' }) as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText(/run is in progress/i)).toBeTruthy();
  });

  it('409 shows the message', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.startScrapeRun.mockRejectedValue(new ApiError(409, { detail: 'A run is already queued or running.' }, 'A run is already queued or running.'));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run all sites' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'A run is already queued or running.' })));
  });

  it('schedule card shows next run and opens the editor', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    renderTab();
    expect(await screen.findByText(/Daily at 07:00 \(America\/New_York\)/)).toBeTruthy();
    expect(screen.getByText(/next run/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule' }));
    expect(await screen.findByLabelText('Time')).toBeTruthy();
  });

  it('saving the schedule sends the chosen values', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.saveScraperSettings.mockResolvedValue({ schedule });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule' }));
    fireEvent.change(await screen.findByLabelText('Time'), { target: { value: '09:30' } });
    fireEvent.change(screen.getByLabelText('Sites'), { target: { value: 'dice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveScraperSettings).toHaveBeenCalledWith({
      enabled: true, time: '09:30', timezone: 'America/New_York', sites: ['dice'], days: [0, 1, 2, 3, 4, 5, 6],
    }));
  });

  it('weekday toggles are saved; the last day cannot be switched off', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.saveScraperSettings.mockResolvedValue({ schedule });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sun' }));
    expect(screen.getByRole('button', { name: 'Sun' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveScraperSettings).toHaveBeenCalledWith(expect.objectContaining({ days: [0, 1, 2, 3, 4, 5] })));
  });

  it('at least one weekday is required', async () => {
    api.getScraperStatus.mockResolvedValue(status({ schedule: { ...schedule, days: [2] } }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Wed' }));
    expect(screen.getByRole('button', { name: 'Wed' }).getAttribute('aria-pressed')).toBe('true');
    expect(api.saveScraperSettings).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, /Daily at 07:00 \(America\/New_York\)/],
    [[0, 1, 2, 3, 4, 5, 6], /Daily at 07:00/],
    [[0, 1, 2, 3, 4, 5], /Mon–Sat at 07:00 \(America\/New_York\)/],
    [[0, 2, 4], /Mon, Wed, Fri at 07:00/],
  ])('schedule label for days %j', async (days, re) => {
    api.getScraperStatus.mockResolvedValue(status({ schedule: { ...schedule, days } }));
    renderTab();
    expect(await screen.findByText(re)).toBeTruthy();
  });

  const todayRow = (scrape: object | null, newJobs = 0) => {
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    return [{ day, scrape, newJobs }];
  };

  it('run all: plain confirm when today has no finished scrape; cancel does nothing, confirm runs', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.listScrapeDays.mockResolvedValue(todayRow(null));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    expect(await screen.findByText('Run all sites now? It takes about 3–4 hours.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.startScrapeRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Run now: all sites' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run all sites' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(null));
  });

  it.each([
    ['failed day', { status: 'failed', finishedAt: '2026-12-02T14:30:00', runIds: [], allSitesDone: null }],
    ['picked-site run only', { status: 'done', finishedAt: '2026-12-02T14:30:00', runIds: [], allSitesDone: null }],
  ])('run all: plain text for a %s', async (_n, scrape) => {
    api.getScraperStatus.mockResolvedValue(status());
    api.listScrapeDays.mockResolvedValue(todayRow(scrape, 5));
    renderTab();
    await waitFor(() => expect(api.listScrapeDays).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    expect(await screen.findByText('Run all sites now? It takes about 3–4 hours.')).toBeTruthy();
  });

  it('run all: opening the dialog refreshes the days', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    renderTab();
    await waitFor(() => expect(api.listScrapeDays).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    await waitFor(() => expect(api.listScrapeDays).toHaveBeenCalledTimes(2));
  });

  it('run all: re-run text when today already finished', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.listScrapeDays.mockResolvedValue(todayRow({ status: 'done', finishedAt: '2026-12-02T14:30:00', runIds: [], allSitesDone: { finishedAt: '2026-12-02T14:30:00', newJobs: 12 } }, 12));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    await waitFor(() => expect(api.listScrapeDays).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(await screen.findByRole('button', { name: 'Run now: all sites' }));
    expect(await screen.findByText(/Today's scrape already finished at .* \(12 new jobs\)\. Re-run all sites\? It takes about 3–4 hours and only adds jobs posted since\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Re-run all sites' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(null));
  });

  const openPicker = async () => fireEvent.click(await screen.findByRole('combobox', { name: 'Sites to run' }));
  const optionNames = () => screen.getAllByRole('option').map((o) => o.textContent);

  it('lists the sites the scraper reports, sorted, and runs the picked ones', async () => {
    api.getScraperStatus.mockResolvedValue(status({ sites: ['remotive', 'himalayas', 'dice'] }));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    await openPicker();
    expect(optionNames()).toEqual(['dice', 'himalayas', 'remotive']);
    fireEvent.click(screen.getByRole('option', { name: 'remotive' }));
    fireEvent.click(screen.getByRole('option', { name: 'dice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run 2 sites' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['remotive', 'dice']));
  });

  it('one picked site; nothing picked disables the button', async () => {
    api.getScraperStatus.mockResolvedValue(status({ sites: ['himalayas'] }));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    expect(((await screen.findByRole('button', { name: 'Run selected site' })) as HTMLButtonElement).disabled).toBe(true);
    await openPicker();
    fireEvent.click(screen.getByRole('option', { name: 'himalayas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run selected site' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['himalayas']));
  });

  it('falls back to sites with jobs before the scraper reports its list', async () => {
    api.getScraperStatus.mockResolvedValue(status({ sites: [] }));
    renderTab();
    await openPicker();
    expect(optionNames()).toEqual(['dice', 'indeed']);
  });
});

describe('ScraperControls panel layout', () => {
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString().replace('Z', '');
  const panelStatus = () => status({
    online: false,
    sites: ['jobright', 'linkedin', 'dice', 'remoterokcetship', 'remotive', 'greenhouse', 'oddboard'],
    siteRuns: {
      dice: { status: 'done', error: null, finishedAt: null }, jobright: { status: 'done', error: null, finishedAt: ago(2) },
      linkedin: { status: 'failed', error: 'blocked by login wall', finishedAt: ago(3) }, remotive: { status: 'done', error: null, finishedAt: ago(100) },
    },
  });
  const summary = { days: 30, since: '', totals: { jobs: 0, new: 0, le1k: 0, unknown: 0 }, sites: [
    { site: 'jobright', seen: 3842 }, { site: 'linkedin', seen: 167 }, { site: 'dice', seen: 320 }, { site: 'manual', seen: 50 },
    { site: 'remoterocketship', seen: 100 }, { site: 'remoterokcetship', seen: 23 }, { site: 'remotive', seen: 40 }, { site: 'jobhabor', seen: 2 },
  ] };
  beforeEach(() => {
    api.getScraperStatus.mockResolvedValue(panelStatus());
    api.getScraperSummary.mockResolvedValue(summary);
    api.getScraperSettings.mockResolvedValue({ sheet: { sheetUrl: '', manualSheetUrl: '' }, serviceAccount: null });
    api.startScrapeRun.mockResolvedValue({});
  });
  const renderPanel = () => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter><ScraperControls sites={[]} layout="panel" /></MemoryRouter>
    </SWRConfig>,
  );
  const group = (name: string) => screen.getByRole('group', { name });
  const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
  const chevron = (name: string) => screen.getByRole('button', { name });
  const rowOf = (site: string) => screen.getByText(site).closest('tr')!;

  it('shows the status line and groups listing full names, counts and last runs on open', async () => {
    renderPanel();
    const large = await screen.findByRole('group', { name: 'Large job boards' });
    expect(screen.getByText(/Offline since/)).toBeTruthy();
    expect(screen.getByText(/Next run .* · Daily/)).toBeTruthy();
    expect(screen.getByText(/Size fill: idle/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit schedule' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sheet settings' })).toBeTruthy();
    expect(within(large).getByText(/3 runnable · 4,329 jobs \(30 d\)/)).toBeTruthy();
    expect(within(large).getAllByRole('row').slice(1).map((r) => r.querySelector('td')?.textContent)).toEqual(['jobright', 'dice', 'linkedin']);
    expect(within(rowOf('jobright')).getByText('3,842')).toBeTruthy();
    expect(within(rowOf('jobright')).getByText('✓ 2h ago')).toBeTruthy();
    expect(within(rowOf('dice')).getByText('✓ done')).toBeTruthy();
    expect(within(rowOf('linkedin')).getByText('⚠ failed 3h ago — blocked by login wall')).toBeTruthy();
    expect(within(rowOf('remotive')).getByText('stale · last ok 4d ago')).toBeTruthy();
    expect(within(rowOf('greenhouse')).getByText('never')).toBeTruthy();
    expect(screen.queryByText('manual')).toBeNull();
  });

  it('sites the scraper does not offer are only in a collapsed Not available group, without checkboxes', async () => {
    renderPanel();
    const na = await screen.findByRole('group', { name: 'Not available to run (1)' });
    expect(within(na).getByText(/doesn't offer now/)).toBeTruthy();
    expect(screen.queryByText('jobhabor')).toBeNull();
    fireEvent.click(chevron('Not available to run (1)'));
    expect(within(na).getByText('jobhabor')).toBeTruthy();
    expect(within(na).queryByRole('checkbox')).toBeNull();
    expect(screen.getAllByRole('checkbox').every((c) => !(c as HTMLInputElement).disabled)).toBe(true);
  });

  it('chevrons collapse and expand; Other starts collapsed', async () => {
    renderPanel();
    await screen.findByRole('group', { name: 'Large job boards' });
    expect(chevron('Large job boards').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(chevron('Large job boards'));
    expect(chevron('Large job boards').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('jobright')).toBeNull();
    expect(screen.queryByText('oddboard')).toBeNull();
    fireEvent.click(chevron('Other / low volume'));
    expect(screen.getByText('oddboard')).toBeTruthy();
  });

  it('filter matches names across groups, hides empty groups and opens collapsed ones', async () => {
    renderPanel();
    await screen.findByRole('group', { name: 'Large job boards' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sites' }), { target: { value: 'ODD' } });
    expect(screen.queryByRole('group', { name: 'Large job boards' })).toBeNull();
    expect(within(group('Other / low volume')).getByText('oddboard')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sites' }), { target: { value: 'zzz' } });
    expect(screen.getByText(/No sites match/)).toBeTruthy();
  });

  it('under a filter the header counts and select-all cover only matching sites; chevrons still toggle', async () => {
    renderPanel();
    await screen.findByRole('group', { name: 'Large job boards' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter sites' }), { target: { value: 'job' } });
    expect(within(group('Large job boards')).getByText('1 runnable matching · 3,842 jobs (30 d)')).toBeTruthy();
    fireEvent.click(box('Large job boards'));
    fireEvent.click(chevron('Large job boards'));
    expect(chevron('Large job boards').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('jobright')).toBeNull();
    fireEvent.click(chevron('Large job boards'));
    expect(chevron('Large job boards').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Run 1 selected' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright']));
  });

  it('merges alias counts under the canonical site and runs the real site id', async () => {
    renderPanel();
    const remote = await screen.findByRole('group', { name: 'Remote-only boards' });
    expect(within(remote).getByText('123')).toBeTruthy();
    expect(within(remote).queryByText(/remoterokcetship/)).toBeNull();
    fireEvent.click(box('remoterocketship'));
    fireEvent.click(screen.getByRole('button', { name: 'Run 1 selected' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['remoterokcetship']));
  });

  it('run bar appears with a selection; group checkbox selects all, partial is indeterminate; runs exactly the ticked ids', async () => {
    renderPanel();
    await screen.findByRole('group', { name: 'Large job boards' });
    expect(screen.queryByRole('button', { name: /selected/ })).toBeNull();
    fireEvent.click(box('Large job boards'));
    expect([box('jobright'), box('dice'), box('linkedin')].every((c) => c.checked)).toBe(true);
    fireEvent.click(box('dice'));
    expect(box('Large job boards').indeterminate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('button', { name: /selected/ })).toBeNull();
    fireEvent.click(box('jobright'));
    fireEvent.click(box('linkedin'));
    fireEvent.click(box('remotive'));
    fireEvent.click(screen.getByRole('button', { name: 'Run 3 selected' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright', 'linkedin', 'remotive']));
  });

  it('a refreshed site list drops ticks the scraper no longer runs', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'dice' }));
    fireEvent.click(box('jobright'));
    expect(screen.getByRole('button', { name: 'Run 2 selected' })).toBeTruthy();
    api.getScraperStatus.mockResolvedValue({ ...panelStatus(), sites: ['jobright'] });
    api.saveScraperSettings.mockResolvedValue({ schedule });
    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule' })); // saving the schedule refreshes the status
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run 1 selected' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright']));
  });

  it('links to the old page All jobs tab', async () => {
    renderPanel();
    expect((await screen.findByRole('link', { name: /Browse all scraped jobs/ })).getAttribute('href')).toBe('/job-scraper?tab=all');
  });

  it('Run all sites still confirms and runs everything', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Run all sites' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Run all sites' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(null));
  });
});
