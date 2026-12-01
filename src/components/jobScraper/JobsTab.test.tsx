// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import JobsTab from './JobsTab';

const api = vi.hoisted(() => ({ listScrapedJobs: vi.fn(), getScraperSettings: vi.fn(), importManualJobs: vi.fn() }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', () => ({ notify }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const renderTab = (sites: string[], url = '/') =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}><JobsTab sites={sites} /></MemoryRouter>
    </SWRConfig>,
  );

describe('JobsTab', () => {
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

  it('import button toasts counts', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    api.getScraperSettings.mockResolvedValue(settings('https://s'));
    api.importManualJobs.mockResolvedValue({ imported: 3, duplicate: 2, invalid: 1, detailsQueued: 3, tab: 'Raw' });
    renderTab(['dice']);
    const btn = await screen.findByRole('button', { name: /Import from Manual\(Raw\)/ });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(btn);
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Imported 3, 2 already stored, 1 invalid; fetching details for 3'));
  });

  it('export disabled without sheet link', async () => {
    api.listScrapedJobs.mockResolvedValue(empty);
    api.getScraperSettings.mockResolvedValue(settings(''));
    renderTab(['dice']);
    const btn = (await screen.findByRole('button', { name: /Export to Google Sheet/ })) as HTMLButtonElement;
    await waitFor(() => expect(btn.title).toBe('Save the sheet link first'));
    expect(btn.disabled).toBe(true);
  });
});
