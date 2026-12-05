// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  listScrapeDays: vi.fn(),
  getScrapeDay: vi.fn(),
  listAccounts: vi.fn(),
  createJobApplyRun: vi.fn(),
  previewJobSheet: vi.fn(),
}));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

import NewRunPanel from './NewRunPanel';

const day = (d: string, approved: number) => ({ day: d, approved });
const ACCOUNTS = { accounts: [
  { _id: 'a1', name: 'Alex Backend', resumes: [{ id: 'r1', filename: 'a.pdf' }] },
  { _id: 'a2', name: 'Alex Full', resumes: [{ id: 'r2', filename: 'b.pdf' }] },
] };

beforeEach(() => {
  window.localStorage.clear();
  api.listScrapeDays.mockResolvedValue([day('2026-12-03', 0), day('2026-12-02', 412), day('2026-12-01', 50)]);
  api.getScrapeDay.mockImplementation(async (d: string) => ({ day: d, approved: d === '2026-12-03' ? 0 : d === '2026-12-01' ? 50 : 412 }));
  api.listAccounts.mockResolvedValue(ACCOUNTS);
  api.createJobApplyRun.mockResolvedValue({ runId: 'run1', status: 'queued', total: 412 });
  api.previewJobSheet.mockResolvedValue({ title: 'T', total: 3, withDescription: 1, urlOnly: 2 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const renderAt = (url = '/job-applies') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}><Routes><Route path="/job-applies" element={<NewRunPanel />} /><Route path="/job-applies/:id" element={<p>run page</p>} /></Routes></MemoryRouter>
  </SWRConfig>,
);
const dayInput = () => screen.getByLabelText('Scraper day') as HTMLSelectElement;
const start = () => screen.getByRole('button', { name: /Start run|Check jobs/ }) as HTMLButtonElement;

describe('NewRunPanel from a scraper day', () => {
  it('defaults to the latest day with approved jobs and shows its count', async () => {
    renderAt();
    expect(await screen.findByText('412 approved')).toBeTruthy();
    expect(dayInput().value).toBe('2026-12-02');
  });

  it('?day= preselects the day source and that day', async () => {
    renderAt('/job-applies?day=2026-12-01');
    expect(await screen.findByText('50 approved')).toBeTruthy();
    expect(dayInput().value).toBe('2026-12-01');
  });

  it('start posts the day with profiles, threshold and max age, and no sheet', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Alex Backend/ }));
    await screen.findByText('412 approved');
    fireEvent.click(start());
    await waitFor(() => expect(api.createJobApplyRun).toHaveBeenCalled());
    const [source, opts] = api.createJobApplyRun.mock.calls[0];
    expect(source).toEqual({ day: '2026-12-02' });
    expect(opts).toEqual({ maxAgeDays: 30, threshold: 75, selection: [{ accountId: 'a1', resumeIds: [] }] });
    expect(api.previewJobSheet).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem('jobApplies.newRun')!)).toMatchObject({ profiles: ['a1'], threshold: 75, maxAgeDays: 30 });
  });

  it('prefills remembered profiles, threshold and max age', async () => {
    window.localStorage.setItem('jobApplies.newRun', JSON.stringify({ profiles: ['a2'], threshold: 82, maxAgeDays: 14 }));
    renderAt();
    expect(((await screen.findByRole('checkbox', { name: /Alex Full/ })) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: /Alex Backend/ }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/Minimum match score/) as HTMLInputElement).value).toBe('82');
    expect((screen.getByLabelText('Max posting age') as HTMLSelectElement).value).toBe('14');
  });

  it('shows the result: described jobs and the already-applied list', async () => {
    api.createJobApplyRun.mockResolvedValue({
      runId: 'run1', status: 'queued', total: 400,
      fromDay: { approved: 412, withText: 403, alreadyAppliedCount: 12, alreadyApplied: [{ url: 'https://x/1', company: 'Acme', title: 'Backend Dev', appliedAt: '2026-11-20T10:00:00Z' }] },
    });
    renderAt();
    await screen.findByText('412 approved');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Alex Backend/ }));
    fireEvent.click(start());
    expect(await screen.findByText(/403 with descriptions — no page fetch/)).toBeTruthy();
    expect(screen.getByText(/12 already applied — left out/)).toBeTruthy();
    expect(screen.queryByText(/Acme/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /12 already applied/ }));
    expect(screen.getByText(/Acme · Backend Dev/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open the run/ }).getAttribute('href')).toBe('/job-applies/run1');
  });

  it('works without profiles: no selection, screen-first label', async () => {
    renderAt();
    await screen.findByText('412 approved');
    expect(start().textContent).toMatch(/Check jobs/);
    expect(start().disabled).toBe(false);
    fireEvent.click(start());
    await waitFor(() => expect(api.createJobApplyRun).toHaveBeenCalled());
    expect(api.createJobApplyRun.mock.calls[0][1]).toEqual({ maxAgeDays: 30, threshold: 75 });
  });

  it('does not read the sheet while the day source is active', async () => {
    window.localStorage.setItem('jobApplies.lastSheetUrl', 'https://docs.google.com/spreadsheets/d/abcdefghij12345/edit');
    renderAt();
    await screen.findByText('412 approved');
    await new Promise((r) => setTimeout(r, 800));
    expect(api.previewJobSheet).not.toHaveBeenCalled();
  });

  it('goes straight to the run with a toast when nothing was left out', async () => {
    api.createJobApplyRun.mockResolvedValue({ runId: 'run1', status: 'queued', total: 412, fromDay: { approved: 412, withText: 403, alreadyAppliedCount: 0, alreadyApplied: [] } });
    renderAt();
    await screen.findByText('412 approved');
    fireEvent.click(start());
    expect(await screen.findByText('run page')).toBeTruthy();
    expect(notify.success).toHaveBeenCalledWith('Started 2026-12-02 · 403 with descriptions — no page fetch');
  });

  it('locks Start while a result is shown and clears it when the day changes', async () => {
    api.createJobApplyRun.mockResolvedValue({ runId: 'run1', status: 'queued', total: 400, fromDay: { approved: 412, withText: 403, alreadyAppliedCount: 1, alreadyApplied: [{ url: 'u', company: 'Acme', title: 'Dev', appliedAt: null }] } });
    renderAt();
    await screen.findByText('412 approved');
    fireEvent.click(start());
    await screen.findByText(/403 with descriptions/);
    expect(start().disabled).toBe(true);
    const toggle = screen.getByRole('button', { name: /1 already applied/ });
    expect(toggle.getAttribute('aria-controls')).toBeTruthy();
    fireEvent.change(dayInput(), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(screen.queryByText(/403 with descriptions/)).toBeNull());
    expect(start().disabled).toBe(false);
  });

  it('shows the backend error text', async () => {
    api.createJobApplyRun.mockRejectedValue(new Error('You already have an active run'));
    renderAt();
    await screen.findByText('412 approved');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Alex Backend/ }));
    fireEvent.click(start());
    expect((await screen.findByRole('alert')).textContent).toContain('You already have an active run');
  });

  it('disables Start when the day has 0 approved', async () => {
    renderAt('/job-applies?day=2026-12-03');
    expect(await screen.findByText('0 approved')).toBeTruthy();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Alex Backend/ }));
    expect(start().disabled).toBe(true);
  });
});

describe('NewRunPanel from a Google Sheet', () => {
  it('keeps the sheet flow: preview, then Check jobs posts sheetUrl', async () => {
    api.createJobApplyRun.mockResolvedValue({ runId: 'run2', status: 'queued', total: 3 });
    renderAt();
    fireEvent.click(await screen.findByRole('radio', { name: /A Google Sheet/ }));
    const url = 'https://docs.google.com/spreadsheets/d/abcdefghij12345/edit';
    fireEvent.change(screen.getByLabelText('Google Sheets link'), { target: { value: url } });
    const btn = await screen.findByRole('button', { name: /Check jobs/ });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(btn);
    await waitFor(() => expect(api.createJobApplyRun).toHaveBeenCalledWith({ sheetUrl: url }, { maxAgeDays: 30 }));
  });
});
