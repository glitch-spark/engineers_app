// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ManualImportDialog from './ManualImportDialog';
import { ApiError } from '../../api/client';

const api = vi.hoisted(() => ({ previewManualImport: vi.fn(), importManualJobs: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ action: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const SHEET = 'https://docs.google.com/spreadsheets/d/abc/edit';
const props = () => ({ day: '2026-12-09', onClose: vi.fn(), onAdded: vi.fn(), onShowManual: vi.fn(), onOpenScraper: vi.fn() });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ManualImportDialog', () => {
  it('new rows: the sheet, its tab, the count and the day; Cancel / Add N jobs', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['12-06 ~ 12-12'], openRows: 15 });
    render(<ManualImportDialog {...props()} />);
    expect(await screen.findByRole('button', { name: 'Add 15 jobs' })).toBeTruthy();
    expect(api.previewManualImport).toHaveBeenCalledWith('2026-12-09');
    expect(screen.getByRole('link', { name: /Manual sheet/ }).getAttribute('href')).toBe(SHEET);
    expect(screen.getByText(/tab "12-06 ~ 12-12"/)).toBeTruthy();
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('(Status is empty)', { exact: false })).toBeTruthy();
    expect(screen.getByText('Dec 9, 2026 · To tailor (approved)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getAllByRole('button').filter((b) => b.classList.contains('btn'))).toHaveLength(1); // one primary button
  });

  it('no new rows: says so, OK only', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 0 });
    const p = props();
    render(<ManualImportDialog {...p} />);
    expect(await screen.findByText('No new rows. Everything in the manual sheet is already imported.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(p.onClose).toHaveBeenCalled();
  });

  it('no manual sheet set: a message, a link to Scraper → Sheets, the primary button disabled', async () => {
    api.previewManualImport.mockResolvedValue({ configured: false, sheetUrl: '', tabs: [], openRows: 0 });
    const p = props();
    render(<ManualImportDialog {...p} />);
    const link = await screen.findByRole('button', { name: 'Scraper → Sheets' });
    expect(screen.getByText(/No manual sheet is set/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add jobs' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(link);
    expect(p.onOpenScraper).toHaveBeenCalled();
  });

  it('a 400 preview error says what to fix, with Try again in place of Add', async () => {
    api.previewManualImport.mockRejectedValue(new ApiError(400, {}, 'Share the sheet with svc@x as Editor'));
    render(<ManualImportDialog {...props()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Share the sheet');
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('any other preview failure (404 mid-deploy, 5xx, network) reads plainly; Try again re-reads the sheet', async () => {
    api.previewManualImport.mockRejectedValueOnce(new ApiError(404, {}, 'Not Found'))
      .mockResolvedValueOnce({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 3 });
    render(<ManualImportDialog {...props()} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe("Couldn't read the manual sheet. Try again in a minute.");
    expect(alert.textContent).not.toContain('Not Found');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Add 3 jobs' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.previewManualImport).toHaveBeenCalledTimes(2);
  });

  it('Add imports into the day, toasts the result with "Show manual jobs", refreshes and closes', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 15 });
    api.importManualJobs.mockResolvedValue({ imported: 12, duplicate: 2, skipped: 1, detailsQueued: 12, remaining: 0, tab: 'Jobs', sheetUrl: SHEET, day: '2026-12-09' });
    const p = props();
    render(<ManualImportDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 15 jobs' }));
    await waitFor(() => expect(p.onClose).toHaveBeenCalled());
    expect(api.importManualJobs).toHaveBeenCalledWith('2026-12-09');
    expect(p.onAdded).toHaveBeenCalled();
    const [msg, label, act] = notify.action.mock.calls[0];
    expect([msg, label]).toEqual(['Added 12 · 2 already in Engineer · 1 bad link', 'Show manual jobs']);
    act();
    expect(p.onShowManual).toHaveBeenCalled();
  });

  it('more open rows than one import takes: says how many now, and to run again for the rest', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 620, maxRows: 500 });
    render(<ManualImportDialog {...props()} />);
    expect(await screen.findByRole('button', { name: 'Add 500 jobs' })).toBeTruthy();
    expect(screen.getByText(/500 of 620 now; run again for the rest/)).toBeTruthy();
  });

  it('closed mid-import: a failure still shows, as an error toast', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 1, maxRows: 500 });
    let fail!: (e: Error) => void;
    api.importManualJobs.mockReturnValue(new Promise((_, rej) => { fail = rej; }));
    const { unmount } = render(<ManualImportDialog {...props()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 job' }));
    unmount();
    fail(new Error('A manual import is already running.'));
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    expect(notify.error.mock.calls[0][0]).toBeInstanceOf(Error);
  });

  it('an import error stays in the dialog', async () => {
    api.previewManualImport.mockResolvedValue({ configured: true, sheetUrl: SHEET, tabs: ['Jobs'], openRows: 1 });
    api.importManualJobs.mockRejectedValue(new Error('A manual import is already running.'));
    const p = props();
    render(<ManualImportDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 job' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already running');
    expect(p.onClose).not.toHaveBeenCalled();
  });
});
