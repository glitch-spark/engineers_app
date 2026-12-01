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

  it('admin changing the sheet link saves it before exporting', async () => {
    const order: string[] = [];
    api.saveSheetSettings.mockImplementation(async () => { order.push('save'); });
    api.exportScrapedJobs.mockImplementation(async (b: { dryRun?: boolean }) => {
      if (!b.dryRun) order.push('export');
      return dry({ added: 12 });
    });
    renderModal(true);
    const btn = await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: 'https://new' } });
    fireEvent.click(btn);
    await screen.findByText(/Added 12 rows to 2026-12-01/);
    expect(api.saveSheetSettings).toHaveBeenCalledWith({ ...sheet, sheetUrl: 'https://new' });
    expect(order).toEqual(['save', 'export']);
  });

  it('a failed save stops the export', async () => {
    api.saveSheetSettings.mockRejectedValue(new ApiError(403, { detail: 'Admins only' }, 'Admins only'));
    api.exportScrapedJobs.mockResolvedValue(dry());
    renderModal(true);
    const btn = await screen.findByRole('button', { name: 'Export 12 jobs' });
    fireEvent.change(screen.getByLabelText('Master sheet'), { target: { value: 'https://new' } });
    fireEvent.click(btn);
    expect((await screen.findByRole('alert')).textContent).toContain('Admins only');
    expect(api.exportScrapedJobs).toHaveBeenCalledTimes(1);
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
    api.exportScrapedJobs.mockResolvedValueOnce(dry()).mockResolvedValueOnce(dry({ added: 12, tabUrl: 'https://s#gid=9' }));
    const onExported = vi.fn();
    renderModal(false, onExported);
    fireEvent.click(await screen.findByRole('button', { name: 'Export 12 jobs' }));
    const link = (await screen.findByRole('link', { name: /Open tab/ })) as HTMLAnchorElement;
    expect(link.href).toBe('https://s/#gid=9');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(onExported).toHaveBeenCalled();
    expect(api.exportScrapedJobs.mock.calls[1][0].dryRun).toBeFalsy();
  });

  it('400 shows inline', async () => {
    api.exportScrapedJobs.mockRejectedValue(new ApiError(400, { error: "Tab names can't contain /" }, "Tab names can't contain /"));
    renderModal();
    expect((await screen.findByRole('alert')).textContent).toContain("Tab names can't contain");
  });
});
