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

const tickFirst = async () => fireEvent.click((await screen.findAllByRole('checkbox'))[0]);
const runSelected = () => screen.getByRole('button', { name: /^Run selected \(\d+\)$/ });
const confirmRun = async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Run' }));
const SOME_SITES = expect.arrayContaining([expect.any(String)]);

describe('ScraperControls', () => {
  afterEach(() => { auth.role = 'admin'; });

  it('staff can edit the schedule but sees no Run all, Run selected, Cancel or site ticks; a team-setting notice says who changed it last', async () => {
    auth.role = 'staff';
    api.getScraperStatus.mockResolvedValue(status({
      activeRun: { id: 'r1', status: 'running', cancelRequested: false, sites: ['all'] },
      schedule: { ...schedule, updatedBy: { id: 'u1', name: 'Ana Lee' }, savedAt: new Date(Date.now() - 3 * 3600_000).toISOString().replace('Z', '') },
    }));
    renderTab();
    await screen.findByText(/Next run/);
    expect(screen.getByRole('button', { name: 'Edit schedule' })).toBeTruthy();
    expect(screen.getByText(/Team setting — changes apply to everyone, starting with the next scheduled scrape \(Tue 07:00 \(New York\)\)\./)).toBeTruthy();
    expect(screen.getByText('Last changed by Ana Lee, 3h ago')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View run' })).toBeTruthy();
    for (const name of ['Cancel run', 'Sheet settings', /Run selected/, /Run all/]) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('saving the schedule toasts that it is for the whole team and starts no run', async () => {
    auth.role = 'staff';
    api.getScraperStatus.mockResolvedValue(status());
    api.saveScraperSettings.mockResolvedValue({ schedule });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved for the whole team. Applies from the next scrape (Tue 07:00 (New York)).'));
    expect(api.startScrapeRun).not.toHaveBeenCalled();
  });

  const sheet = (sheetUrl: string) => ({ sheet: { sheetUrl, manualSheetUrl: 'https://m' }, serviceAccount: null });

  it('staff does not see Sheet settings; admin does; nobody has the old Manual(Raw) import', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.getScraperSettings.mockResolvedValue(sheet('https://s'));
    auth.role = 'staff';
    renderTab();
    await screen.findByText(/Next run/);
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

  it('Run selected runs exactly the ticked sites after a short confirm, and is off while a run is active', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    await screen.findByRole('button', { name: 'Run selected (0)' });
    expect((runSelected() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Run all/ })).toBeNull();
    await tickFirst();
    fireEvent.click(runSelected());
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Run \d+ sites?\?/);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.startScrapeRun).not.toHaveBeenCalled();
    fireEvent.click(runSelected());
    await confirmRun();
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(SOME_SITES));
    cleanup();
    api.getScraperStatus.mockResolvedValue(status({ activeRun: { id: 'r1', status: 'running' } }));
    renderTab();
    await waitFor(() => expect((runSelected() as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText(/run is in progress/i)).toBeTruthy();
  });

  it('409 shows the message', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    api.startScrapeRun.mockRejectedValue(new ApiError(409, { detail: 'A run is already queued or running.' }, 'A run is already queued or running.'));
    renderTab();
    await tickFirst();
    fireEvent.click(runSelected());
    await confirmRun();
    expect(await within(screen.getByRole('dialog')).findByText('A run is already queued or running.')).toBeTruthy(); // the dialog stays open with why
  });

  it('schedule line shows next run and opens the editor', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    renderTab();
    expect(await screen.findByText(/Next run .* \(New York\) · Daily/)).toBeTruthy();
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
    [undefined, /\(New York\) · Daily/],
    [[0, 1, 2, 3, 4, 5, 6], /· Daily/],
    [[0, 1, 2, 3, 4, 5], /\(New York\) · Mon–Sat/],
    [[0, 2, 4], /· Mon, Wed, Fri/],
  ])('schedule label for days %j', async (days, re) => {
    api.getScraperStatus.mockResolvedValue(status({ schedule: { ...schedule, days } }));
    renderTab();
    expect(await screen.findByText(re)).toBeTruthy();
  });
});

describe('ScraperControls waiting, errors and the schedule days', () => {
  it('a failed status load shows an error with Retry', async () => {
    api.getScraperStatus.mockRejectedValue(new Error('down'));
    renderTab();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load the scraper status")).toBeTruthy();
    api.getScraperStatus.mockResolvedValue(status());
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Online · last check-in/)).toBeTruthy();
  });

  it('the weekday toggles show which days are on', async () => {
    api.getScraperStatus.mockResolvedValue(status({ schedule: { ...schedule, days: [0, 2] } }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule' }));
    const days = await screen.findByRole('group', { name: 'Days' });
    const mon = within(days).getByRole('button', { name: 'Mon' });
    const tue = within(days).getByRole('button', { name: 'Tue' });
    expect(mon.getAttribute('aria-pressed')).toBe('true');
    expect(tue.getAttribute('aria-pressed')).toBe('false');
    expect(mon.className).toContain('segmented-btn-active');
    expect(tue.className).not.toContain('segmented-btn-active');
  });

  it('Run selected: the confirm stays open with a busy button until the run is queued; a double click queues one run', async () => {
    api.getScraperStatus.mockResolvedValue(status());
    let done!: (v: unknown) => void;
    api.startScrapeRun.mockReturnValue(new Promise((r) => { done = r; }));
    renderTab();
    await tickFirst();
    fireEvent.click(runSelected());
    const dialog = await screen.findByRole('dialog');
    const run = within(dialog).getByRole('button', { name: 'Run' });
    fireEvent.click(run);
    fireEvent.click(run);
    expect(api.startScrapeRun).toHaveBeenCalledTimes(1);
    expect(run.getAttribute('aria-busy')).toBe('true');
    done({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('ScraperControls site groups', () => {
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
      <MemoryRouter><ScraperControls sites={[]} /></MemoryRouter>
    </SWRConfig>,
  );
  const group = (name: string) => screen.getByRole('group', { name });
  const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
  const chevron = (name: string) => screen.getByRole('button', { name });
  const runConfirmed = async (n: number) => {
    fireEvent.click(screen.getByRole('button', { name: `Run selected (${n})` }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Run' }));
  };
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
    await runConfirmed(1);
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright']));
  });

  it('merges alias counts under the canonical site and runs the real site id', async () => {
    renderPanel();
    const remote = await screen.findByRole('group', { name: 'Remote-only boards' });
    expect(within(remote).getByText('123')).toBeTruthy();
    expect(within(remote).queryByText(/remoterokcetship/)).toBeNull();
    fireEvent.click(box('remoterocketship'));
    await runConfirmed(1);
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['remoterokcetship']));
  });

  it('the run bar counts the selection; group checkbox selects all, partial is indeterminate; runs exactly the ticked ids', async () => {
    renderPanel();
    await screen.findByRole('group', { name: 'Large job boards' });
    expect((screen.getByRole('button', { name: 'Run selected (0)' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(box('Large job boards'));
    expect([box('jobright'), box('dice'), box('linkedin')].every((c) => c.checked)).toBe(true);
    fireEvent.click(box('dice'));
    expect(box('Large job boards').indeterminate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect((screen.getByRole('button', { name: 'Run selected (0)' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(box('jobright'));
    fireEvent.click(box('linkedin'));
    fireEvent.click(box('remotive'));
    await runConfirmed(3);
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright', 'linkedin', 'remotive']));
  });

  it('a refreshed site list drops ticks the scraper no longer runs', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'dice' }));
    fireEvent.click(box('jobright'));
    expect(screen.getByRole('button', { name: 'Run selected (2)' })).toBeTruthy();
    api.getScraperStatus.mockResolvedValue({ ...panelStatus(), sites: ['jobright'] });
    api.saveScraperSettings.mockResolvedValue({ schedule });
    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule' })); // saving the schedule refreshes the status
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Run selected (1)' });
    await runConfirmed(1);
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['jobright']));
  });

  it('no link to an all-jobs list, and no Run all sites button', async () => {
    renderPanel();
    await screen.findByRole('button', { name: 'Run selected (0)' });
    expect(screen.queryByRole('link', { name: /Browse all scraped jobs/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Run all/ })).toBeNull();
  });

  it('Run selected confirms with the site count, then runs the ticked sites', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'dice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run selected (1)' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('Run 1 site?');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith(['dice']));
  });
});
