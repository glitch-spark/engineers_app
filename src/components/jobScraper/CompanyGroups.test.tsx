// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CompanyGroups from './CompanyGroups';

const api = vi.hoisted(() => ({ getDayGroups: vi.fn(), listDayJobs: vi.fn(), reviewDayJobs: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const FILTERS = { review: 'new', hideClearance: 'true' };
const job = { id: 'j1', url: 'https://x/j1', title: 'Backend Engineer', company: 'Acme', companySize: '', sizeBand: '', role: '', location: '', postedAt: null, firstSeenAt: '2026-12-02T07:00:00', sites: [], possibleDuplicate: false, manual: false, addedBy: '', exportedAt: null, applied: false, details: 'done', detailsError: null, review: 'new', reviewBy: null, reviewAt: null, facts: null };

beforeEach(() => {
  api.getDayGroups.mockResolvedValue({ groups: [{ companyKey: 'acme', company: 'Acme', count: 6, titles: 2, toReview: 6 }] });
  api.listDayJobs.mockResolvedValue({ jobs: [job], pagination: { page: 1, limit: 100, total: 1, totalPages: 1, hasNext: false, hasPrev: false } });
  api.reviewDayJobs.mockResolvedValue({ updated: 6 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const rows = (jobs: { id: string; title: string }[]) => jobs.map((j) => <tr key={j.id}><td>{j.title}</td></tr>);
const renderIt = (onChanged = vi.fn(), canSkipAll = true) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <table><CompanyGroups day="2026-12-02" filters={FILTERS} canSkipAll={canSkipAll} onChanged={onChanged} rows={rows} /></table>
  </SWRConfig>,
);
const header = (text: string) => screen.findByRole('button', { name: text });

describe('CompanyGroups', () => {
  it('lists groups with the same filters', async () => {
    renderIt();
    expect(await header('Acme · 6 jobs')).toBeTruthy();
    expect(api.getDayGroups).toHaveBeenCalledWith('2026-12-02', FILTERS);
  });

  it('renders nothing without groups', async () => {
    api.getDayGroups.mockResolvedValue({ groups: [] });
    const { container } = renderIt();
    await waitFor(() => expect(api.getDayGroups).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('the first group opens on load and lists that company only; its header collapses it', async () => {
    renderIt();
    expect(await screen.findByText('Backend Engineer')).toBeTruthy();
    expect(api.listDayJobs).toHaveBeenCalledWith('2026-12-02', { ...FILTERS, companyKey: 'acme', limit: '100' });
    fireEvent.click(await header('Acme · 6 jobs'));
    expect(screen.queryByText('Backend Engineer')).toBeNull();
  });

  it('Skip all asks first, then skips the company', async () => {
    const onChanged = vi.fn();
    renderIt(onChanged);
    await header('Acme · 6 jobs');
    fireEvent.click(screen.getByRole('button', { name: 'Skip all Acme' }));
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip 6 jobs' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'skipped', filters: { ...FILTERS, companyKey: 'acme' } }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('hides Skip all when not allowed', async () => {
    renderIt(vi.fn(), false);
    await header('Acme · 6 jobs');
    expect(screen.queryByRole('button', { name: /Skip all/ })).toBeNull();
  });

  it('says when an expanded group is cut at 100', async () => {
    api.getDayGroups.mockResolvedValue({ groups: [{ companyKey: 'acme', company: 'Acme', count: 150, titles: 2, toReview: 150 }] });
    renderIt();
    expect(await screen.findByText('Showing 100 of 150')).toBeTruthy();
  });
});
