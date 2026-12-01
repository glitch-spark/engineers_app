// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { ApiError } from '../../api/client';
import RunsTab from './RunsTab';

const api = vi.hoisted(() => ({ getScraperStatus: vi.fn(), startScrapeRun: vi.fn(), saveScraperSettings: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify: toast }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const schedule = { enabled: true, time: '07:00', timezone: 'America/New_York', sites: ['all'] };
const status = (over = {}) => ({
  online: true, lastSeenAt: new Date(Date.now() - 12000).toISOString().replace('Z', ''), version: '1',
  busy: false, sizeFillRunning: false, sizeFillStartedAt: null, activeRun: null, schedule,
  nextScheduledAt: '2026-12-01T12:00:00', ...over,
});
const renderTab = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter><RunsTab sites={['dice', 'indeed']} /></MemoryRouter>
    </SWRConfig>,
  );

describe('RunsTab', () => {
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
      enabled: true, time: '09:30', timezone: 'America/New_York', sites: ['dice'],
    }));
  });

  it('one-site run uses the sites the scraper reports, sorted', async () => {
    api.getScraperStatus.mockResolvedValue(status({ sites: ['remotive', 'himalayas'] }));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Run one site' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith('himalayas'));
  });

  it('falls back to sites with jobs before the scraper reports its list', async () => {
    api.getScraperStatus.mockResolvedValue(status({ sites: [] }));
    api.startScrapeRun.mockResolvedValue({});
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Run one site' }));
    await waitFor(() => expect(api.startScrapeRun).toHaveBeenCalledWith('dice'));
  });
});
