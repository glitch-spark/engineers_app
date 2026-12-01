// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '../../api/client';
import { JOB_SCRAPER_URL_DEFAULTS, parseJobScraperValues } from '../../lib/jobScraperFilters';
import ExportModal from './ExportModal';

const api = vi.hoisted(() => ({ exportScrapedJobs: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const filters = parseJobScraperValues({ ...JOB_SCRAPER_URL_DEFAULTS, band: 'le1k' });
const sheet = { sheetUrl: 'https://s', scrapedTab: 'Engineer', manualRawTab: 'Raw', manualTab: 'Filtered' };
const dry = (o = {}) => ({ count: 5, added: 0, remaining: 0, tab: 'Engineer', sheetTitle: null, sheetUrl: 'https://s', serviceAccount: 'sa@x', ...o });
const renderModal = (onExported = vi.fn()) =>
  render(<ExportModal filters={filters} sheet={sheet} onClose={vi.fn()} onExported={onExported} />);

describe('ExportModal', () => {
  it('shows dry-run count and exports with current filters', async () => {
    api.exportScrapedJobs.mockResolvedValueOnce(dry()).mockResolvedValueOnce(dry({ added: 5, sheetTitle: 'T' }));
    const onExported = vi.fn();
    renderModal(onExported);
    const btn = await screen.findByRole('button', { name: 'Export 5' });
    expect(api.exportScrapedJobs).toHaveBeenCalledWith(expect.objectContaining({ size: ['le1k'], target: 'scraped', dryRun: true }));
    fireEvent.click(btn);
    await waitFor(() => expect(onExported).toHaveBeenCalled());
    const second = api.exportScrapedJobs.mock.calls[1][0];
    expect(second).toMatchObject({ size: ['le1k'], target: 'scraped' });
    expect(second.dryRun).toBeFalsy();
  });

  it('shows "of" when remaining > 0 and re-runs on target change', async () => {
    api.exportScrapedJobs.mockResolvedValue(dry({ count: 500, remaining: 120 }));
    renderModal();
    expect(await screen.findByRole('button', { name: 'Export 500 of 620' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Manual\(Filtered\)/));
    await waitFor(() => expect(api.exportScrapedJobs).toHaveBeenLastCalledWith(expect.objectContaining({ target: 'manual', dryRun: true })));
  });

  it('shows server error inline', async () => {
    api.exportScrapedJobs.mockRejectedValue(new ApiError(409, { detail: 'Sheet busy' }, 'Sheet busy'));
    renderModal();
    expect((await screen.findByRole('alert')).textContent).toContain('Sheet busy');
  });
});
