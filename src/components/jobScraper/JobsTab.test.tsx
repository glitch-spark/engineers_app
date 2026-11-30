// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import JobsTab from './JobsTab';

const api = vi.hoisted(() => ({ listScrapedJobs: vi.fn() }));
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
});
