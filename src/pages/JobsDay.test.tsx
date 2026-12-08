// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { notify } from '../lib/notify';
import JobsDay from './JobsDay';

const api = vi.hoisted(() => ({
  getScrapeDay: vi.fn(), listJobDays: vi.fn(), listAllJobRows: vi.fn(), previewJobSheet: vi.fn(), importJobSheet: vi.fn(), syncJobDay: vi.fn(), listJobRows: vi.fn(), getJobsSettings: vi.fn(), listAccounts: vi.fn(), listJobAppliesResumeModels: vi.fn(),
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
// Like the real table, it reports the counts of its response (All days takes the tab pills from it).
const tableCounts = vi.hoisted(() => ({ value: { ready: 5, tailored: 4, applied: 3, hidden: 0 } }));
vi.mock('../components/jobs/StepTable', async () => {
  const { useEffect } = await import('react');
  return {
    default: ({ step, leading, ...p }: { step: string; day: string; runId?: string; profile: string; leading?: React.ReactNode; dayLink?: (d: string) => unknown; onCounts?: (c: unknown) => void }) => {
      const { onCounts } = p;
      useEffect(() => { onCounts?.(tableCounts.value); }, [onCounts]);
      return <>{leading}<p>table {step}</p><p data-testid="table-props">{JSON.stringify({ day: p.day, runId: p.runId, profile: p.profile, dayLink: !!p.dayLink })}</p></>;
    },
  };
});
vi.mock('../components/jobs/OlderResumesDialog', () => ({ default: () => <p>older resumes dialog</p> }));
vi.mock('../components/jobs/SettingsDrawer', () => ({ default: ({ open }: { open: boolean }) => (open ? <p>drawer open</p> : null) }));

const info = (toReview: number) => ({ day: '2026-12-07', toReview, approved: 1, skipped: 0, newJobs: 5, scrape: null, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 } });
const rows = (c: Partial<Record<string, number>> = {}) => ({ runId: 'r1', minMatch: 80, items: [], counts: { ready: 0, tailored: 0, applied: 0, hidden: 0, ...c } });

const jobDay = (day: string, toReview = 0) => ({ ...info(toReview), day, mine: { ready: 0, tailored: 0, applied: 0 } });
const props = () => JSON.parse(screen.getByTestId('table-props').textContent ?? '{}');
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
  api.listJobDays.mockResolvedValue([jobDay('2026-12-07', 10), jobDay('2026-12-06', 2)]);
  api.listAllJobRows.mockResolvedValue({ ...rows({ ready: 5, tailored: 4, applied: 3 }), runStatus: 'done', pagination: { page: 1, limit: 1, total: 5, totalPages: 5, hasNext: true, hasPrev: false } });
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

  it('⋯ More → Older resumes (before Jobs page) opens its dialog; no Resume history header link', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: '⋯ More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Older resumes (before Jobs page)' }));
    expect(await screen.findByText('older resumes dialog')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Resume history' })).toBeNull();
  });

  it('a single day does not load the days list until the Day picker is used', async () => {
    renderAt();
    await screen.findByRole('tab', { name: /^Needs tailoring/ });
    expect(api.listJobDays).not.toHaveBeenCalled();
    fireEvent.focus(screen.getByLabelText('Day'));
    await waitFor(() => expect(api.listJobDays).toHaveBeenCalledTimes(1));
  });

  it('the Day picker offers All days (last 30) and the days, and navigates', async () => {
    renderAt();
    const picker = await screen.findByLabelText('Day') as HTMLSelectElement;
    fireEvent.focus(picker);
    await waitFor(() => expect([...picker.options].map((o) => o.textContent)).toEqual(['All days (last 30)', 'Mon 7 Dec', 'Sun 6 Dec']));
    expect(picker.value).toBe('2026-12-07');
    fireEvent.change(picker, { target: { value: 'all' } });
    expect(await screen.findByRole('heading', { name: 'Jobs · All days' })).toBeTruthy();
    expect(screen.getByText('Showing every day from the last 30 days')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-12-06' } });
    expect(await screen.findByRole('heading', { name: 'Jobs · Sun 6 Dec' })).toBeTruthy();
  });

  it('All days: counts from the table, Review disabled with its reason shown, the table spans every day', async () => {
    renderAt('/jobs/days/all');
    expect(await screen.findByRole('heading', { name: 'Jobs · All days' })).toBeTruthy();
    await waitFor(() => expect(selected()).toMatch(/^Needs tailoring 5/));
    const review = await screen.findByRole('tab', { name: /^Review 12/ }) as HTMLButtonElement;
    expect(review.disabled).toBe(true);
    expect(review.textContent).toContain('pick a day');
    expect(review.title).toBe('Pick a day to review');
    expect(screen.getByRole('tab', { name: /^Resumes ready 4/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Applied 3/ })).toBeTruthy();
    expect(props()).toEqual({ day: 'all', profile: '', dayLink: true });
    expect(api.listAllJobRows).not.toHaveBeenCalled(); // no separate counts call
    expect(api.syncJobDay).not.toHaveBeenCalled();
    expect(api.getScrapeDay).not.toHaveBeenCalled();
    // import is per day
    fireEvent.click(screen.getByRole('button', { name: '⋯ More' }));
    expect(screen.queryByRole('menuitem', { name: 'Import jobs from sheet…' })).toBeNull();
  });

  it('All days with ?step=review opens the first usable step instead', async () => {
    renderAt('/jobs/days/all?step=review');
    expect(await screen.findByText('table ready')).toBeTruthy();
    expect(selected()).toMatch(/^Needs tailoring/);
  });

  it('the Profile dropdown (selected profiles) filters the steps: counts and table; no search box', async () => {
    api.listAccounts.mockResolvedValue({ accounts: [{ _id: 'a1', name: 'Ana' }, { _id: 'a2', name: 'Raj' }] });
    renderAt('/jobs/days/2026-12-07?step=ready');
    await screen.findByText('table ready');
    expect(screen.queryByLabelText('Search job or company')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Profile:\s*All/ }));
    expect(screen.queryByLabelText('Raj')).toBeNull(); // only the settings' selected profiles
    fireEvent.click(screen.getByLabelText('Ana'));
    expect(screen.getByRole('button', { name: /Profile:\s*Ana/ })).toBeTruthy();
    await waitFor(() => expect(props()).toEqual({ day: '2026-12-07', runId: 'r1', profile: 'a1', dayLink: true }));
    await waitFor(() => expect(api.listJobRows).toHaveBeenLastCalledWith('2026-12-07', 'ready', 'r1', { profile: 'a1' }));
  });

  it('shows title, back link and step counts', async () => {
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Jobs · Mon 7 Dec' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Days list' }).getAttribute('href')).toBe('/jobs');
    expect(await screen.findByRole('tab', { name: /^Needs tailoring.*3/ })).toBeTruthy();
  });

  it('the settings bar (with the model label) shows only on Needs tailoring', async () => {
    for (const step of ['review', 'tailored', 'applied']) {
      cleanup();
      renderAt(`/jobs/days/2026-12-07?step=${step}`);
      await screen.findByRole('tab', { name: /^Needs tailoring/ });
      await screen.findByText(step === 'review' ? 'review body 2026-12-07' : `table ${step}`);
      expect(screen.queryByText('Working as 1 of 2 profiles')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull();
    }
    cleanup();
    renderAt('/jobs/days/2026-12-07?step=ready');
    expect(await screen.findByText('Working as 1 of 2 profiles')).toBeTruthy();
    expect(screen.getByText('· Resume Claude Haiku 5.5')).toBeTruthy();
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

  it('has no Add job button; ⋯ More → Import jobs from sheet… opens the dialog', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: '⋯ More' }));
    expect(screen.queryByRole('button', { name: /Add job/ })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import jobs from sheet…' }));
    expect(await screen.findByRole('dialog', { name: 'Import jobs from a sheet' })).toBeTruthy();
    expect(screen.getByText('into Mon 7 Dec')).toBeTruthy();
  });

  async function openImport() {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: '⋯ More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import jobs from sheet…' }));
    await screen.findByRole('dialog', { name: 'Import jobs from a sheet' });
  }
  const csv = () => new File(['Link\nhttps://x/a'], 'jobs.csv', { type: 'text/csv' });
  const imp = () => screen.getByRole('button', { name: /^Import \d+ jobs$/ }) as HTMLButtonElement;

  it('import is disabled with a reason until a preview succeeds; a sheet link previews, counts render, import toasts and refreshes rows', async () => {
    api.previewJobSheet.mockResolvedValue({ title: 'T', total: 5, withDescription: 1, urlOnly: 4, links: 8, duplicates: 2 });
    api.importJobSheet.mockResolvedValue({ added: 5, skipped: 3, day: '2026-12-07' });
    vi.spyOn(notify, 'success').mockImplementation(() => '');
    await openImport();
    expect(imp().disabled).toBe(true);
    expect(screen.getByText('Add a file or a sheet link to preview it.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Google Sheet link'), { target: { value: 'https://docs.google.com/spreadsheets/d/x' } });
    expect(imp().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('5 new')).toBeTruthy();
    expect(api.previewJobSheet).toHaveBeenCalledWith({ sheetUrl: 'https://docs.google.com/spreadsheets/d/x' });
    expect(screen.getByText('2 repeated in the sheet')).toBeTruthy();
    expect(screen.getByText('Links already in this day are skipped on import')).toBeTruthy();
    expect(screen.queryByText(/invalid/)).toBeNull();
    expect(screen.getByText('Only you see imported jobs')).toBeTruthy();
    expect(imp().disabled).toBe(false);
    const before = api.listJobRows.mock.calls.length;
    fireEvent.click(imp());
    await waitFor(() => expect(api.listJobRows.mock.calls.length).toBeGreaterThan(before));
    expect(api.importJobSheet).toHaveBeenCalledWith('2026-12-07', expect.any(FormData));
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Imported 5 · skipped 3'));
  });

  it('browsing and dropping a file both call preview', async () => {
    api.previewJobSheet.mockResolvedValue({ title: 'T', total: 1, withDescription: 0, urlOnly: 1 });
    await openImport();
    const f = csv();
    fireEvent.change(screen.getByTestId('sheet-file'), { target: { files: [f] } });
    await waitFor(() => expect(api.previewJobSheet).toHaveBeenCalledWith({ file: f }));
    const g = new File(['x'], 'b.xlsx');
    fireEvent.drop(screen.getByText(/jobs\.csv/).closest('label')!, { dataTransfer: { files: [g] } });
    await waitFor(() => expect(api.previewJobSheet).toHaveBeenCalledWith({ file: g }));
  });

  it('a wrong file type shows a message and does not preview', async () => {
    await openImport();
    fireEvent.change(screen.getByTestId('sheet-file'), { target: { files: [new File(['x'], 'cv.pdf')] } });
    expect((await screen.findByRole('alert')).textContent).toBe('Use a .xlsx or .csv file.');
    expect(api.previewJobSheet).not.toHaveBeenCalled();
  });

  it('a drop while a preview is in flight is ignored', async () => {
    let done!: (v: unknown) => void;
    api.previewJobSheet.mockReturnValue(new Promise((r) => { done = r; }));
    await openImport();
    fireEvent.change(screen.getByTestId('sheet-file'), { target: { files: [csv()] } });
    await waitFor(() => expect(api.previewJobSheet).toHaveBeenCalledTimes(1));
    fireEvent.drop(screen.getByText(/jobs\.csv/).closest('label')!, { dataTransfer: { files: [new File(['x'], 'b.xlsx')] } });
    expect(api.previewJobSheet).toHaveBeenCalledTimes(1);
    done({ title: 'T', total: 1, withDescription: 0, urlOnly: 1 });
    expect(await screen.findByText('1 new')).toBeTruthy();
  });

  it('Download template saves a CSV with Company, Link, Description', async () => {
    const make = vi.fn(() => 'blob:x');
    URL.createObjectURL = make; URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await openImport();
    fireEvent.click(screen.getByRole('button', { name: 'Download template' }));
    expect(click).toHaveBeenCalled();
    const blob = (make.mock.calls[0] as unknown as [Blob])[0];
    const text = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsText(blob); });
    expect(text).toMatch(/^Company,Link,Description/);
    click.mockRestore();
  });
});
