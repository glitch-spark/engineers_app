// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import AllJobsTab from './AllJobsTab';

const api = vi.hoisted(() => ({ listScrapedJobs: vi.fn(), getScraperSettings: vi.fn(), retryJobDetails: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', () => ({ notify }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); auth.role = 'admin'; });

const renderTab = (sites: string[], url = '/') =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}><AllJobsTab sites={sites} /></MemoryRouter>
    </SWRConfig>,
  );

describe('AllJobsTab', () => {
  it('shows an alert when the list request fails', async () => {
    api.listScrapedJobs.mockRejectedValue(new Error('boom'));
    renderTab(['dice']);
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load jobs: boom");
  });

  it('keeps a site missing from the summary visible in the select', async () => {
    api.listScrapedJobs.mockResolvedValue({ jobs: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } });
    renderTab(['dice'], '/?site=oldsite');
    expect(await screen.findByText('oldsite')).toBeTruthy();
  });

  const settings = (sheetUrl: string) => ({
    schedule: {}, serviceAccount: 'sa@x',
    sheet: { sheetUrl, scrapedTab: 'Engineer', manualRawTab: 'Raw', manualTab: 'Filtered' },
  });
  const empty = { jobs: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } };

  it('export without sheet link: disabled for staff, open for admin', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    api.getScraperSettings.mockResolvedValue(settings(''));
    auth.role = 'staff';
    renderTab(['dice']);
    const btn = (await screen.findByRole('button', { name: /Export to master sheet/ })) as HTMLButtonElement;
    await waitFor(() => expect(btn.title).toBe('Ask an admin to set the sheet link'));
    expect(btn.disabled).toBe(true);
    cleanup();
    auth.role = 'admin';
    renderTab(['dice']);
    const adminBtn = (await screen.findByRole('button', { name: /Export to master sheet/ })) as HTMLButtonElement;
    await waitFor(() => expect(adminBtn.disabled).toBe(false));
    fireEvent.click(adminBtn);
    expect(await screen.findByLabelText('Master sheet')).toBeTruthy();
  });

  it('details pending count shown', async () => {
    api.listScrapedJobs.mockResolvedValue({ ...empty, detailsPending: 4 });
    renderTab(['dice']);
    expect(await screen.findByText('4 details pending')).toBeTruthy();
  });

  it('Show closed sends closed=show', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    renderTab(['dice']);
    fireEvent.click(await screen.findByLabelText('Show closed'));
    await waitFor(() => expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ closed: 'show' })));
  });

  it('Show Not SWE sends nonswe=show; hidden by default', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    renderTab(['dice']);
    const box = (await screen.findByLabelText('Show Not SWE')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.not.objectContaining({ nonswe: 'show' }));
    fireEvent.click(box);
    await waitFor(() => expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ nonswe: 'show' })));
  });

  it('search sends q', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    renderTab(['dice']);
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'backend' } });
    await waitFor(() => expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'backend' })), { timeout: 3000 });
  });

  it('Show skipped and applied: hidden by default, sends show=all when checked', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    renderTab(['dice']);
    const box = (await screen.findByLabelText('Show skipped and applied')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.not.objectContaining({ show: 'all' }));
    fireEvent.click(box);
    await waitFor(() => expect(api.listScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ show: 'all' })));
  });

  it('each row links to its day page', async () => {
    const job = { id: 'j1', url: 'https://x', title: 'Old job', company: 'Acme', companySize: null, sizeBand: 'unknown', role: 'other_swe',
      location: '', postedAt: null, firstSeenAt: '2026-10-02T03:00:00Z', day: '2026-10-01', sites: [], possibleDuplicate: false, manual: false,
      exportedAt: null, applied: false, details: 'done', detailsError: null };
    api.listScrapedJobs.mockResolvedValue({ ...empty, jobs: [job] });
    renderTab(['dice']);
    expect((await screen.findByRole('link', { name: /2026-10-01/ })).getAttribute('href')).toBe('/job-scraper/days/2026-10-01');
  });

  it('Retry calls the api and refetches the list', async () => {
    const job = { id: 'j1', url: 'https://x', title: '', company: '', companySize: null, sizeBand: 'unknown', role: 'other_swe',
      location: '', postedAt: null, firstSeenAt: '2026-11-21T00:00:00Z', day: '2026-11-20', sites: [], possibleDuplicate: false, manual: true,
      exportedAt: null, applied: false, details: 'failed', detailsError: 'x' };
    api.listScrapedJobs.mockResolvedValue({ ...empty, jobs: [job], detailsPending: 0 });
    api.retryJobDetails.mockResolvedValue({ id: 'j1', details: 'pending' });
    renderTab(['dice']);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.retryJobDetails).toHaveBeenCalledWith('j1'));
    await waitFor(() => expect(api.listScrapedJobs.mock.calls.length).toBeGreaterThan(1));
  });

  const failedJob = { id: 'j1', url: 'https://x', title: '', company: '', companySize: null, sizeBand: 'unknown', role: 'other_swe',
    location: '', postedAt: null, firstSeenAt: '2026-11-21T00:00:00Z', day: '2026-11-20', sites: [], possibleDuplicate: false, manual: true,
    exportedAt: null, applied: false, details: 'failed', detailsError: 'x' };

  it('double click on Retry sends one POST', async () => {
    api.listScrapedJobs.mockResolvedValue({ ...empty, jobs: [failedJob], detailsPending: 0 });
    let done!: () => void;
    api.retryJobDetails.mockReturnValue(new Promise<void>((r) => { done = r; }));
    renderTab(['dice']);
    const btn = await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(api.retryJobDetails).toHaveBeenCalledTimes(1);
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { done(); });
  });

  it('retry error is toasted and the list is refetched', async () => {
    api.listScrapedJobs.mockResolvedValue({ ...empty, jobs: [failedJob], detailsPending: 0 });
    api.retryJobDetails.mockRejectedValue(new Error('409'));
    renderTab(['dice']);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    await waitFor(() => expect(api.listScrapedJobs.mock.calls.length).toBeGreaterThan(1));
  });

  it('unchecking Show closed returns to default; Clear hidden', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    renderTab(['dice'], '/?closed=show');
    const box = (await screen.findByLabelText('Show closed')) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.queryByRole('button', { name: /clear/i })).not.toBeNull();
    fireEvent.click(box);
    await waitFor(() => expect(box.checked).toBe(false));
    expect(screen.queryByRole('button', { name: /clear/i })).toBeNull();
  });

  describe('polling', () => {
    afterEach(() => vi.useRealTimers());
    const run = async (pending: number) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      api.listScrapedJobs.mockResolvedValue({ ...empty, detailsPending: pending });
      renderTab(['dice']);
      await screen.findByText(/No jobs match/);
      const before = api.listScrapedJobs.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
      return api.listScrapedJobs.mock.calls.length - before;
    };
    it('refetches every 10s while details pending', async () => { expect(await run(2)).toBeGreaterThan(0); });
    it('does not poll when none pending', async () => { expect(await run(0)).toBe(0); });
  });
});
