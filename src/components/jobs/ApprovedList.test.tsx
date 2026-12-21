// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import ApprovedList from './ApprovedList';

const api = vi.hoisted(() => ({ listDayJobs: vi.fn(), finalReview: vi.fn(), listReviewers: vi.fn(), getScrapedJob: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ user: { id: 'lead', role: 'staff', canLeadReview: true } }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => auth }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));
// The panel has its own tests: here it only shows what it was opened with and lets a test act as it would.
vi.mock('../jobScraper/JobPanel', async (orig) => ({
  ...(await orig<object>()),
  default: ({ id, step, canDecide, onChanged: changed, onAdvance, onClose }: {
    id: string; step?: string; canDecide?: boolean; onChanged: () => void; onAdvance: () => void; onClose: () => void;
  }) => (
    <aside aria-label="Job details">
      <p>panel {id} {step} {canDecide ? 'manager' : 'reader'}</p>
      <button type="button" onClick={() => { changed(); onAdvance(); }}>decided</button>
      <button type="button" onClick={onClose}>close</button>
    </aside>
  ),
}));

const job = (id: string, proposedBy: string) => ({
  id, url: `https://x/${id}`, title: `Job ${id}`, company: 'Acme', companySize: null, sizeBand: 'unknown', role: 'backend', location: 'Remote',
  postedAt: null, firstSeenAt: '2026-12-02T07:00:00', sites: [], possibleDuplicate: false, manual: false, addedBy: '', exportedAt: null,
  applied: false, details: 'done', detailsError: null, review: 'proposed', reviewBy: proposedBy, reviewAt: '2026-12-02T10:00:00Z',
  proposedBy, proposedAt: '2026-12-02T10:00:00Z', facts: null,
});
const page = (jobs: unknown[]) => ({ jobs, pagination: { page: 1, limit: 25, total: jobs.length, totalPages: 1, hasNext: false, hasPrev: false } });
const onChanged = vi.fn();
const onCount = vi.fn();

const renderList = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter><ApprovedList day="2026-12-02" onChanged={onChanged} onCount={onCount} /></MemoryRouter>
  </SWRConfig>,
);
const lastParams = () => api.listDayJobs.mock.calls.at(-1)![1] as Record<string, string>;
const row = (title: string) => screen.getByRole('link', { name: title }).closest('tr') as HTMLElement;

beforeEach(() => {
  auth.user = { id: 'lead', role: 'staff', canLeadReview: true };
  api.listDayJobs.mockResolvedValue(page([job('a', 'Andrew A'), job('b', 'Bharath B')]));
  api.finalReview.mockResolvedValue({ updated: 1 });
  api.listReviewers.mockResolvedValue({ reviewers: [{ id: 'u2', name: 'Andrew A' }, { id: 'u3', name: 'Bharath B' }] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Approved step', () => {
  it("lists the day's approvals waiting for the check, with who approved them, and reports the count", async () => {
    renderList();
    expect(await screen.findByRole('link', { name: 'Job a' })).toBeTruthy();
    expect(lastParams()).toMatchObject({ review: 'proposed', closed: 'show' });
    expect(within(row('Job a')).getByText('Andrew A')).toBeTruthy();
    await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(2));
  });

  it('a lead moves one job to To tailor; only that row is busy', async () => {
    let done!: (v: unknown) => void;
    api.finalReview.mockReturnValue(new Promise((r) => { done = r; }));
    renderList();
    fireEvent.click(within(await screen.findByRole('link', { name: 'Job a' }).then(() => row('Job a'))).getByRole('button', { name: 'Move Job a to To tailor' }));
    expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'approve', ids: ['a'] });
    const pressed = within(row('Job a')).getByRole('button', { name: 'Move Job a to To tailor' });
    expect(pressed.getAttribute('aria-busy')).toBe('true');
    expect(pressed.textContent).toContain('Moving…');
    expect((within(row('Job b')).getByRole('button', { name: 'Move Job b to To tailor' }) as HTMLButtonElement).disabled).toBe(true);
    done({ updated: 1 });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(notify.success).toHaveBeenCalledWith('1 job moved to To tailor');
  });

  it('a lead sends a job back or skips it', async () => {
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    fireEvent.click(within(row('Job a')).getByRole('button', { name: 'Send Job a back to To review' }));
    await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'back', ids: ['a'] }));
    fireEvent.click(within(row('Job b')).getByRole('button', { name: 'Skip Job b' }));
    await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'skip', ids: ['b'] }));
  });

  it('Move all asks with the count and sends no ids', async () => {
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: 'Move all 2 to To tailor' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move all 2 to To tailor?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move 2 jobs' }));
    await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'approve' }));
  });

  it('Move all is only offered for the whole list, never for a search (it moves every waiting job)', async () => {
    renderList();
    await screen.findByRole('button', { name: 'Move all 2 to To tailor' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'acme' } });
    await waitFor(() => expect(lastParams().q).toBe('acme'));
    expect(screen.queryByRole('button', { name: /^Move all/ })).toBeNull();
    expect(screen.getByText(/Tick jobs to move them/)).toBeTruthy();
  });

  it('a reviewer sees the list read only', async () => {
    auth.user = { id: 'u2', role: 'staff', canLeadReview: false };
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    expect(screen.getByText(/Waiting for a review lead.s check/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /to To tailor/ })).toBeNull();
  });

  it('search and Approved by narrow the list', async () => {
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'acme' } });
    await waitFor(() => expect(lastParams().q).toBe('acme'));
    fireEvent.change(await screen.findByLabelText('Approved by'), { target: { value: 'Andrew A' } });
    await waitFor(() => expect(lastParams().proposedBy).toBe('Andrew A'));
  });

  it('empty and failed lists', async () => {
    api.listDayJobs.mockResolvedValue(page([]));
    renderList();
    expect(await screen.findByText('Nothing waiting for a check')).toBeTruthy();
    cleanup();
    api.listDayJobs.mockRejectedValue(new Error('down'));
    renderList();
    expect(await screen.findByText(/Couldn.t load the approved jobs/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('a job opens in the panel beside the list, on the Approved step, for a manager', async () => {
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    expect(screen.getByText('Click a job to read it here.')).toBeTruthy();
    fireEvent.click(within(row('Job a')).getByRole('button', { name: /show details/ }));
    expect(screen.getByText('panel a approved manager')).toBeTruthy();
    expect(within(row('Job a')).getByRole('button', { name: /show details/ }).getAttribute('aria-current')).toBe('true');
  });

  it('anyone else opens a job only to read it', async () => {
    auth.user = { id: 'u9', role: 'staff', canLeadReview: false };
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    fireEvent.click(within(row('Job b')).getByRole('button', { name: /show details/ }));
    expect(screen.getByText('panel b approved reader')).toBeTruthy();
  });

  it('a decision in the panel refreshes the list and the page, and opens the next job', async () => {
    renderList();
    await screen.findByRole('link', { name: 'Job a' });
    fireEvent.click(within(row('Job a')).getByRole('button', { name: /show details/ }));
    const calls = api.listDayJobs.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'decided' }));
    expect(screen.getByText('panel b approved manager')).toBeTruthy();
    await waitFor(() => expect(api.listDayJobs.mock.calls.length).toBeGreaterThan(calls));
    expect(onChanged).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    expect(screen.getByText('Click a job to read it here.')).toBeTruthy();
  });
});
