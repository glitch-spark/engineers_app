// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import JobsDay from './JobsDay';

const api = vi.hoisted(() => ({
  getScrapeDay: vi.fn(), addJob: vi.fn(), syncJobDay: vi.fn(), listJobRows: vi.fn(), getJobsSettings: vi.fn(), listAccounts: vi.fn(), listJobAppliesResumeModels: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
// Like the real DayReview, an approve also refreshes the day's info (the To-review count).
vi.mock('../components/jobScraper/DayReview', async () => {
  const { useSWRConfig } = await import('swr');
  return {
    default: ({ day, onApproved, exporting, onExportClose, actions, discard }: { day: string; onApproved?: () => void; exporting?: boolean; onExportClose?: () => void; actions?: ReactNode; discard: { onDirty: (d: boolean) => void } }) => {
      const { mutate } = useSWRConfig();
      return <>
        <button type="button" onClick={() => discard.onDirty(true)}>edit the open job</button>
        <div data-testid="filter-row">{actions}</div>
        <button type="button" onClick={() => { void mutate(['job-scraper-day', day]); onApproved?.(); }}>review body {day}</button>
        {exporting && <button type="button" onClick={onExportClose}>close export</button>}
      </>;
    },
  };
});
const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
vi.mock('../components/jobScraper/ScraperControls', () => ({ default: () => <p>scraper controls</p> }));
vi.mock('../components/jobs/StepTable', () => ({ default: ({ step }: { step: string }) => <p>table {step}</p> }));
vi.mock('../components/jobs/SettingsDrawer', () => ({ default: ({ open }: { open: boolean }) => (open ? <p>drawer open</p> : null) }));

const info = (toReview: number) => ({ day: '2026-12-07', toReview, approved: 1, skipped: 0, newJobs: 5, scrape: null, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 } });
const rows = (c: Partial<Record<string, number>> = {}) => ({ runId: 'r1', minMatch: 80, items: [], counts: { ready: 0, tailored: 0, applied: 0, hidden: 0, ...c } });

const renderAt = (url = '/jobs/days/2026-12-07') => render(
  <StrictMode>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/jobs/days/:day" element={<JobsDay />} /><Route path="/jobs" element={<p>days list</p>} /></Routes>
      </MemoryRouter>
    </SWRConfig>
  </StrictMode>,
);
const selected = () => screen.getByRole('tab', { selected: true }).textContent;

beforeEach(() => {
  api.getScrapeDay.mockResolvedValue(info(10));
  api.syncJobDay.mockResolvedValue({ runId: 'r1', added: 0, status: 'done' });
  api.listJobRows.mockResolvedValue(rows({ ready: 3 }));
  api.getJobsSettings.mockResolvedValue({ accountIds: ['a1'], resumeModel: null, minMatch: 80, defaults: { resumeModel: 'haiku' } });
  api.listAccounts.mockResolvedValue({ accounts: [{ _id: 'a1' }, { _id: 'a2' }] });
  api.listJobAppliesResumeModels.mockResolvedValue({ models: [{ id: 'haiku', label: 'Claude Haiku 5.5' }] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('JobsDay', () => {
  it('admin gets Scraper settings that open the scraper controls in a side panel; staff does not', async () => {
    auth.role = 'admin';
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /Scraper/ }));
    expect(await screen.findByText('scraper controls')).toBeTruthy();
    cleanup();
    auth.role = 'staff';
    renderAt();
    await screen.findByRole('tab', { name: /^Needs tailoring/ });
    expect(screen.queryByRole('button', { name: /Scraper/ })).toBeNull();
  });

  it('links to Resume history', async () => {
    renderAt();
    expect((await screen.findByRole('link', { name: 'Resume history' })).getAttribute('href')).toBe('/resume/generated');
  });

  it('shows title, back link and step counts', async () => {
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Jobs · Mon 7 Dec' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '← All days' }).getAttribute('href')).toBe('/jobs');
    expect(await screen.findByRole('tab', { name: /^Needs tailoring.*3/ })).toBeTruthy();
  });

  it('the settings bar (with the model label) is absent on Review and shown on the other steps', async () => {
    renderAt('/jobs/days/2026-12-07?step=review');
    await screen.findByText('review body 2026-12-07');
    expect(screen.queryByText('Working as 1 of 2 profiles')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull();
    for (const step of ['ready', 'tailored', 'applied']) {
      cleanup();
      renderAt(`/jobs/days/2026-12-07?step=${step}`);
      expect(await screen.findByText('Working as 1 of 2 profiles')).toBeTruthy();
      expect(screen.getByText('· Resume Claude Haiku 5.5')).toBeTruthy();
    }
  });

  it('defaults to Review when there is something to review, else the first step with work', async () => {
    renderAt();
    await waitFor(() => expect(selected()).toMatch(/^Review/));
    cleanup();
    api.getScrapeDay.mockResolvedValue(info(0));
    renderAt();
    await waitFor(() => expect(selected()).toMatch(/^Needs tailoring/));
    cleanup();
    api.listJobRows.mockResolvedValue(rows({ tailored: 2 }));
    renderAt();
    await waitFor(() => expect(selected()).toMatch(/^Resumes ready/));
  });

  it('polls the step counts while the run is scoring and stops once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.listJobRows.mockResolvedValue({ ...rows(), runStatus: 'queued' });
    renderAt('/jobs/days/2026-12-07?step=ready');
    await screen.findByText('table ready');
    api.listJobRows.mockResolvedValue({ ...rows({ ready: 4 }), runStatus: 'done' });
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Needs tailoring 4/ })).toBeTruthy());
    const m = api.listJobRows.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(api.listJobRows.mock.calls.length).toBe(m);
    vi.useRealTimers();
  });

  it('Review has Export filtered… in its overflow menu (the day review export)', async () => {
    renderAt();
    await screen.findByText('review body 2026-12-07');
    // in the review filter row (no row of its own), and the step tabs sit flush on that row
    expect(within(screen.getByTestId('filter-row')).getByRole('button', { name: 'More actions' })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Steps' }).className).toContain('mb-0');
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export filtered…' }));
    fireEvent.click(await screen.findByText('close export'));
    await waitFor(() => expect(screen.queryByText('close export')).toBeNull());
  });

  it('a failed sync says the day could not load, not that it is past retention', async () => {
    api.syncJobDay.mockRejectedValue(new Error('boom'));
    renderAt('/jobs/days/2026-12-07?step=ready');
    expect(await screen.findByText(/Couldn't sync this day: boom/)).toBeTruthy();
    expect(await screen.findByText("Couldn't load this day's jobs.")).toBeTruthy();
    expect(screen.queryByText(/past retention/)).toBeNull();
  });

  it('stays on Review when toReview drops to 0 mid-session', async () => {
    renderAt();
    await waitFor(() => expect(selected()).toMatch(/^Review/));
    api.getScrapeDay.mockResolvedValue(info(0));
    fireEvent.click(screen.getByText('review body 2026-12-07'));
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Review 0/ })).toBeTruthy());
    expect(selected()).toMatch(/^Review/);
  });

  it('does not mount Review before the counts are in', async () => {
    let release: (v: unknown) => void = () => {};
    api.listJobRows.mockReturnValue(new Promise((r) => { release = r; }));
    api.getScrapeDay.mockResolvedValue(info(0));
    renderAt();
    await screen.findByRole('heading', { name: 'Jobs · Mon 7 Dec' });
    expect(screen.queryByText('review body 2026-12-07')).toBeNull();
    release(rows({ tailored: 1 }));
    await waitFor(() => expect(selected()).toMatch(/^Resumes ready/));
    expect(screen.queryByText('review body 2026-12-07')).toBeNull();
  });

  it('shows an error line when sync fails and still opens Review', async () => {
    api.syncJobDay.mockRejectedValue(new Error('boom'));
    renderAt();
    expect(await screen.findByText(/Couldn't sync this day: boom/)).toBeTruthy();
    expect(await screen.findByText('review body 2026-12-07')).toBeTruthy();
  });

  it.each([['getScrapeDay'], ['listJobRows']])('clears the spinner and shows the error when %s fails', async (fn) => {
    api[fn as 'getScrapeDay'].mockRejectedValue(new Error('down'));
    renderAt();
    expect(await screen.findByText(/Couldn't load this day: down/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull());
    expect(screen.getByRole('tab', { selected: true })).toBeTruthy();
  });

  it('renders the step table for steps 2 to 4', async () => {
    renderAt('/jobs/days/2026-12-07?step=tailored');
    expect(await screen.findByText('table tailored')).toBeTruthy();
  });

  it('honours ?step= and writes it on tab click', async () => {
    renderAt('/jobs/days/2026-12-07?step=applied');
    await waitFor(() => expect(selected()).toMatch(/^Applied/));
    fireEvent.click(screen.getByRole('tab', { name: /^Review/ }));
    await waitFor(() => expect(selected()).toMatch(/^Review/));
  });

  it('unsaved panel edits on Review: a step tab asks "Discard changes?" first', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'edit the open job' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Needs tailoring/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    expect(selected()).toMatch(/^Review/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(selected()).toMatch(/^Needs tailoring/));
  });

  it('syncs once per mount (StrictMode) and again after an approve', async () => {
    renderAt();
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByText('review body 2026-12-07'));
    await waitFor(() => expect(api.syncJobDay).toHaveBeenCalledTimes(2));
    expect(api.syncJobDay).toHaveBeenCalledWith('2026-12-07');
  });

  it('a day past retention (runId null) still shows Review, and an Applied empty state', async () => {
    api.syncJobDay.mockResolvedValue({ runId: null, added: 0, status: null });
    api.listJobRows.mockResolvedValue({ runId: null, minMatch: 80, items: [], counts: { ready: 0, tailored: 0, applied: 0, hidden: 0 } });
    renderAt();
    expect(await screen.findByText('review body 2026-12-07')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Applied/ }));
    expect(await screen.findByText(/past retention/)).toBeTruthy();
  });

  it('Change… opens the settings drawer', async () => {
    renderAt('/jobs/days/2026-12-07?step=ready');
    fireEvent.click(await screen.findByRole('button', { name: 'Change…' }));
    expect(screen.getByText('drawer open')).toBeTruthy();
  });

  it('+ Add job adds to this day and refreshes its rows', async () => {
    api.addJob.mockResolvedValue({ rowId: 'r1', runId: 'r1' });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add job' }));
    fireEvent.change(screen.getByLabelText(/Job link/), { target: { value: 'https://x/a' } });
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'Text' } });
    const before = api.listJobRows.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.listJobRows.mock.calls.length).toBeGreaterThan(before));
    expect(api.addJob).toHaveBeenCalledWith('2026-12-07', expect.objectContaining({ url: 'https://x/a' }));
  });

  it('?add=1 opens Add job (the old /resume lands here)', async () => {
    renderAt('/jobs/days/2026-12-07?add=1');
    expect(await screen.findByLabelText(/Job link/)).toBeTruthy();
  });
});
