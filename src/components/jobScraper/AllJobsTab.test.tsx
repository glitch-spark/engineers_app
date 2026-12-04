// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import AllJobsTab from './AllJobsTab';

const api = vi.hoisted(() => ({ listScrapedJobs: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const job = {
  id: 'j1', url: 'https://x/1', title: 'Old Backend Job', company: 'Acme', companySize: null, sizeBand: 'unknown', role: 'backend',
  location: '', postedAt: null, firstSeenAt: '2026-10-02T12:00:00Z', sites: [{ site: 'dice', firstSeenAt: '2026-10-02T12:00:00Z' }],
  possibleDuplicate: false, manual: false, exportedAt: null, applied: false, details: 'done', detailsError: null,
};
const PAGE = { jobs: [job], detailsPending: 0, pagination: { page: 1, limit: 25, total: 1, totalPages: 1, hasNext: false, hasPrev: false } };
const lastParams = () => api.listScrapedJobs.mock.calls.at(-1)![0] as Record<string, unknown>;
const renderTab = (url = '/job-scraper?tab=all') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}><AllJobsTab /></MemoryRouter>
  </SWRConfig>,
);

describe('AllJobsTab', () => {
  it('searches by q and links each row to its first-seen day', async () => {
    api.listScrapedJobs.mockResolvedValue(PAGE);
    renderTab();
    await screen.findByText('Old Backend Job');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'backend' } });
    await waitFor(() => expect(lastParams().q).toBe('backend'));
    const link = screen.getByRole('link', { name: /›/ });
    expect(link.getAttribute('href')).toMatch(/^\/job-scraper\/days\/2026-10-0[23]$/);
  });

  it('hides skipped and applied by default; the toggle sends show=all', async () => {
    api.listScrapedJobs.mockResolvedValue(PAGE);
    renderTab();
    await screen.findByText('Old Backend Job');
    expect(lastParams().show).toBeUndefined();
    fireEvent.click(screen.getByLabelText('Show skipped and applied'));
    await waitFor(() => expect(lastParams().show).toBe('all'));
  });

  it('shows an alert when the list request fails', async () => {
    api.listScrapedJobs.mockRejectedValue(new Error('boom'));
    renderTab();
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });
});
