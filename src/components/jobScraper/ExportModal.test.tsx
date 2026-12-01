// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ApiError } from '../../api/client';
import { JOB_SCRAPER_URL_DEFAULTS, parseJobScraperValues } from '../../lib/jobScraperFilters';
import ExportModal from './ExportModal';

const api = vi.hoisted(() => ({ exportScrapedJobs: vi.fn(), saveSheetSettings: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

const filters = parseJobScraperValues({ ...JOB_SCRAPER_URL_DEFAULTS, band: 'le1k' });
const sheet = { sheetUrl: 'https://s', scrapedTab: 'Engineer', manualRawTab: 'Raw', manualTab: 'Filtered' };
const dry = (o = {}) => ({
  count: 12, added: 0, alreadyInSheet: 0, alreadyInTab: 0, remaining: 0, tab: '2026-12-01', tabExists: false,
  tabUrl: 'https://s', sheetTitle: 'Master', sheetUrl: 'https://s', serviceAccount: 'sa@x', ...o,
});
const renderModal = (isAdmin = false, onExported = vi.fn()) =>
  render(<ExportModal filters={filters} sheet={sheet} isAdmin={isAdmin} onClose={vi.fn()} onExported={onExported} />);

describe('ExportModal', () => {
  it('dry run fills the tab and count', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal();
    expect(await screen.findByRole('button', { name: 'Export 12 jobs' })).toBeTruthy();
    expect((screen.getByLabelText('Tab') as HTMLInputElement).value).toBe('2026-12-01');
    expect(screen.getByText('New tab')).toBeTruthy();
    expect(api.exportScrapedJobs).toHaveBeenCalledWith(expect.objectContaining({ size: ['le1k'], target: 'day', dryRun: true }));
  });

  it('shows "of" when remaining > 0', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry({ count: 500, remaining: 120 }));
    renderModal();
    expect(await screen.findByRole('button', { name: 'Export 500 of 620 jobs' })).toBeTruthy();
  });

  it('editing the tab re-runs the dry run with that tab', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal();
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    api.exportScrapedJobs.mockResolvedValue(dry({ tab: 'Mon', tabExists: true, alreadyInTab: 3 }));
    fireEvent.change(screen.getByLabelText('Tab'), { target: { value: 'Mon' } });
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(api.exportScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'Mon', dryRun: true }));
    expect(await screen.findByText('Exists · 3 of these already in it')).toBeTruthy();
  });

  it('changed link shows Save link & check and hides the preview', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal(true);
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: 'https://new' } });
    expect(screen.getByRole('button', { name: 'Save link & check' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Export/ })).toBeNull();
    expect(screen.queryByText('Master')).toBeNull();
    expect(screen.queryByText('New tab')).toBeNull();
  });

  it('saving the link re-runs the dry run, then Export appears', async () => {
    api.saveSheetSettings.mockResolvedValue({});
    api.exportScrapedJobs.mockResolvedValue(dry({ count: 7 }));
    const onSheetSaved = vi.fn();
    render(<ExportModal filters={filters} sheet={{ ...sheet, sheetUrl: '' }} isAdmin onClose={vi.fn()} onExported={vi.fn()} onSheetSaved={onSheetSaved} />);
    expect(api.exportScrapedJobs).not.toHaveBeenCalled();
    const save = screen.getByRole('button', { name: 'Save link & check' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: ' https://new ' } });
    fireEvent.click(save);
    expect(await screen.findByRole('button', { name: 'Export 7 jobs' })).toBeTruthy();
    expect(api.saveSheetSettings).toHaveBeenCalledWith({ ...sheet, sheetUrl: 'https://new' });
    expect(onSheetSaved).toHaveBeenCalled();
    expect(api.exportScrapedJobs).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
  });

  it('a failed save shows inline and does not dry-run', async () => {
    api.saveSheetSettings.mockRejectedValue(new ApiError(403, { detail: 'Admins only' }, 'Admins only'));
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal(true);
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: 'https://new' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save link & check' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Admins only');
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(1);
  });

  it('whitespace link disables Save', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal(true);
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: '   ' } });
    expect((screen.getByRole('button', { name: 'Save link & check' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('empty tab uses the default and shows it as placeholder', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal();
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Tab'), { target: { value: '' } });
    expect((screen.getByLabelText('Tab') as HTMLInputElement).placeholder).toBe('2026-12-01');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(await screen.findByRole('button', { name: 'Export 12 jobs' }));
    await screen.findByText(/Added/);
    expect(api.exportScrapedJobs.mock.calls.at(-1)![0].tab).toBeUndefined();
  });

  it('double click exports once; inputs lock afterwards; non-Google tabUrl gets no link', async () => {
    api.exportScrapedJobs.mockResolvedValueOnce(dry()).mockResolvedValue(dry({ added: 12, tabUrl: 'https://evil.example/x' }));
    renderModal();
    const btn = await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await screen.findByText(/Added 12 rows/);
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText('Tab') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('link', { name: /Open tab/ })).toBeNull();
  });

  it('non-admin sees the sheet link read-only', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal(false);
    await screen.findByRole('button', { name: 'Export 12 jobs' });
    expect(screen.queryByRole('textbox', { name: 'Master sheet' })).toBeNull();
    expect(screen.getByText('https://s')).toBeTruthy();
    expect(screen.getByText('Master')).toBeTruthy();
    expect(screen.getByText(/sa@x/)).toBeTruthy();
  });

  it('success shows Open tab link to tabUrl', async () => {
    api.exportScrapedJobs.mockResolvedValueOnce(dry()).mockResolvedValueOnce(dry({ added: 12, tabUrl: 'https://docs.google.com/spreadsheets/d/x#gid=9' }));
    const onExported = vi.fn();
    renderModal(false, onExported);
    fireEvent.click(await screen.findByRole('button', { name: 'Export 12 jobs' }));
    const link = (await screen.findByRole('link', { name: /Open tab/ })) as HTMLAnchorElement;
    expect(link.href).toBe('https://docs.google.com/spreadsheets/d/x#gid=9');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(onExported).toHaveBeenCalled();
    expect(api.exportScrapedJobs.mock.calls[1][0].dryRun).toBeFalsy();
  });

  it('a failed dry run offers Check again, which re-runs it', async () => {
    api.exportScrapedJobs.mockRejectedValueOnce(new ApiError(400, { error: 'not shared' }, 'not shared'));
    renderModal(true);
    expect(await screen.findByText('not shared')).toBeTruthy();
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(1);
    api.exportScrapedJobs.mockResolvedValue(dry());
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('button', { name: 'Export 12 jobs' })).toBeTruthy();
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });

  it('400 shows inline', async () => {
    api.exportScrapedJobs.mockRejectedValue(new ApiError(400, { error: "Tab names can't contain /" }, "Tab names can't contain /"));
    renderModal();
    expect((await screen.findByRole('alert')).textContent).toContain("Tab names can't contain");
  });
});
