// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  getJobApplyRun: vi.fn(),
  listJobApplyRows: vi.fn(),
  tailorAllJobApplies: vi.fn(),
  syncJobApplyRunInfo: vi.fn(),
  cancelJobApplyRun: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'admin' } }) }));

import JobApplyRun from './JobApplyRun';

const PAGINATION = { page: 1, limit: 25, total: 2, totalPages: 1, hasNext: false, hasPrev: false };
const row = (id: string, company: string, companySize: string | null) => ({
  _id: id, rowIndex: 1, url: null, title: `Role ${id}`, company, status: 'done', companySize, companySizeMin: null,
  gates: [], profileGates: [], topScore: 80, suggestions: [], appliedResumes: [], applied: false,
  applications: [], previouslyApplied: [], tailored: [], openProfiles: [], exportedProfiles: [], tailorOnly: [],
  allowedLocations: [],
});
const RUN = {
  _id: 'r1', fileName: 'jobs.csv', status: 'done', phase: 'score', assignments: {}, threshold: 70, maxAgeDays: 30,
  counts: { total: 2, extracted: 2, failed: 0, excluded: 0 }, suggested: 2, createdAt: '2026-12-01T00:00:00Z',
  selection: [], profiles: [{ accountId: 'a1', name: 'Alice' }],
  applications: { jobs: 2, toGo: 2, applied: 0, ready: 0, tailoring: 0, needsResume: 2, byProfile: [{ accountId: 'a1', name: 'Alice', toGo: 2, ready: 0 }] },
};

function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={['/job-applies/r1']}>
        <Routes><Route path="/job-applies/:runId" element={<JobApplyRun />} /></Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}
const lastRowsParams = () => api.listJobApplyRows.mock.calls.at(-1)?.[1];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  api.getJobApplyRun.mockResolvedValue(RUN);
  api.syncJobApplyRunInfo.mockResolvedValue({ updated: 0 });
  api.tailorAllJobApplies.mockResolvedValue({ queued: 0, skippedCap: 0 });
  api.listJobApplyRows.mockResolvedValue({
    rows: [row('x1', 'Acme', '51-200 employees'), row('x2', 'Globex', null)],
    pagination: PAGINATION,
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('JobApplyRun company size', () => {
  it('shows company size under the company', async () => {
    renderPage();
    expect(await screen.findByText(/Acme/)).toBeTruthy();
    expect(await screen.findByText('51-200 employees')).toBeTruthy();
    expect(screen.getByText('size unknown')).toBeTruthy();
  });

  it('size filter refetches rows with maxEmployees', async () => {
    renderPage();
    await screen.findByText('51-200 employees');
    expect(lastRowsParams()?.maxEmployees).toBeUndefined();
    fireEvent.change(screen.getByLabelText('Company size'), { target: { value: '1000' } });
    await waitFor(() => expect(lastRowsParams()).toMatchObject({ maxEmployees: 1000, page: 1 }));
  });

  it('hints that tab counts ignore the size filter', async () => {
    renderPage();
    await screen.findByText('51-200 employees');
    expect(screen.queryByText('Counts on the tabs include all sizes')).toBeNull();
    fireEvent.change(screen.getByLabelText('Company size'), { target: { value: '1000' } });
    expect(await screen.findByText('Counts on the tabs include all sizes')).toBeTruthy();
  });

  it('tailor all sends the size filter', async () => {
    renderPage();
    await screen.findByText('51-200 employees');
    fireEvent.change(screen.getByLabelText('Company size'), { target: { value: '200' } });
    fireEvent.click(await screen.findByRole('button', { name: /Tailor resumes/ }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', expect.objectContaining({ dryRun: true, maxEmployees: 200 })));
    expect(api.tailorAllJobApplies.mock.calls.at(-1)?.[1]?.rowIds).toBeUndefined();
  });

  it('a run that fails to load says so with Retry, not "Loading run…" for good; failed rows are not "No jobs match this view."', async () => {
    api.getJobApplyRun.mockRejectedValue(new Error('down'));
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load this run");
    expect(screen.queryByText(/Loading run/)).toBeNull();
    cleanup();
    api.getJobApplyRun.mockResolvedValue(RUN);
    api.listJobApplyRows.mockRejectedValue(new Error('down'));
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load the jobs");
    expect(screen.queryByText('No jobs match this view.')).toBeNull();
  });

  it('after a failed page the pagers are not stuck busy', async () => {
    const many = { ...PAGINATION, total: 60, totalPages: 3, hasNext: true };
    api.listJobApplyRows.mockImplementation(async (_id: string, p: { page: number }) => {
      if (p.page === 2) throw new Error('down');
      return { rows: [row('x1', 'Acme', null)], pagination: many };
    });
    renderPage();
    await screen.findByText(/Acme/);
    const pager = screen.getByRole('navigation', { name: 'Pages (top)' });
    fireEvent.click(within(pager).getByRole('button', { name: 'Page 2' }));
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load the jobs");
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Pages (top)' }).hasAttribute('aria-busy')).toBe(false));
    expect(screen.getByRole('navigation', { name: 'Pages (bottom)' }).hasAttribute('aria-busy')).toBe(false);
  });

  it('tailor with ticked rows sends rowIds and the size filter', async () => {
    renderPage();
    await screen.findByText('51-200 employees');
    fireEvent.change(screen.getByLabelText('Company size'), { target: { value: '200' } });
    fireEvent.click((await screen.findAllByRole('checkbox'))[1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', expect.objectContaining({ dryRun: true, rowIds: expect.any(Array), maxEmployees: 200 })));
  });

  it('Cancel run asks first, says Cancelling… while it runs, and keeps the dialog open on a failure', async () => {
    api.getJobApplyRun.mockResolvedValue({ ...RUN, status: 'running' });
    let fail!: (e: unknown) => void;
    api.cancelJobApplyRun.mockReturnValue(new Promise((_, rej) => { fail = rej; }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
    const dialog = await screen.findByRole('dialog');
    expect(api.cancelJobApplyRun).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel run' }));
    expect(await within(dialog).findByRole('button', { name: 'Cancelling…' })).toBeTruthy();
    fail(new Error('The run already finished'));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('The run already finished');
    expect(api.cancelJobApplyRun).toHaveBeenCalledTimes(1);
  });

  it('an empty filtered view says so and offers Clear filters', async () => {
    api.listJobApplyRows.mockImplementation(async (_id: string, p: { maxEmployees?: number }) => ({
      rows: p.maxEmployees ? [] : [row('x1', 'Acme', '51-200 employees')],
      pagination: PAGINATION,
    }));
    renderPage();
    await screen.findByText('51-200 employees');
    fireEvent.change(screen.getByLabelText('Company size'), { target: { value: '50' } });
    expect(await screen.findByText('No jobs match these filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('51-200 employees')).toBeTruthy();
    expect(screen.queryByText('No jobs match these filters')).toBeNull();
    expect((screen.getByLabelText('Company size') as HTMLSelectElement).value).toBe('');
  });
});
