// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExportSheetDialog from './ExportSheetDialog';
import { Toaster } from 'react-hot-toast';

window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never; // the Toaster

const api = vi.hoisted(() => ({ exportJobApplySheet: vi.fn(), exportJobApplyChecks: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const result = (ready: number, waiting: number) => ({
  ready, added: 0, waiting, alreadyExported: 0, noFile: 0, sheetTitle: 'Team', tab: 'Apply · Dec 8', sheetUrl: 'https://docs.google.com/spreadsheets/d/abcdefghijkl', serviceAccount: null,
});

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ExportSheetDialog with several runs (Jobs › All days)', () => {
  it('each run exports its own jobs of the scope, one after the other; the counts add up', async () => {
    api.exportJobApplySheet.mockImplementation(async (id: string, body: { dryRun?: boolean }) => ({ ...result(id === 'r1' ? 2 : 3, 1), added: body.dryRun ? 0 : id === 'r1' ? 2 : 3 }));
    const scope = { rowProfiles: { a: ['Ana'], b: ['Ana'] } };
    render(<ExportSheetDialog open runId={['r1', 'r2']} scope={scope} onClose={vi.fn()} onExported={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 5 rows' }));
    await waitFor(() => expect(api.exportJobApplySheet).toHaveBeenCalledTimes(4));
    expect(api.exportJobApplySheet.mock.calls.map(([id, b]) => [id, !!b.dryRun])).toEqual([['r1', true], ['r2', true], ['r1', false], ['r2', false]]);
    for (const [, body] of api.exportJobApplySheet.mock.calls) expect(body.rowProfiles).toEqual(scope.rowProfiles);
  });

  it('says "Email copied" only when the copy worked', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.assign(navigator, { clipboard: { writeText } });
    api.exportJobApplySheet.mockResolvedValue({ ...result(2, 0), serviceAccount: 'svc@p.iam.gserviceaccount.com' });
    render(<><Toaster /><ExportSheetDialog open runId="r1" onClose={vi.fn()} onExported={vi.fn()} /></>);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy the email to share the sheet with' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('svc@p.iam.gserviceaccount.com'));
    expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
    expect(screen.queryByText('Email copied')).toBeNull();
  });

  it('a run that fails is reported with its reason; the others still export', async () => {
    api.exportJobApplySheet.mockImplementation(async (id: string, body: { dryRun?: boolean }) => {
      if (id === 'r2' && !body.dryRun) throw new Error('quota');
      return { ...result(2, 0), added: body.dryRun ? 0 : 2 };
    });
    render(<><Toaster /><ExportSheetDialog open runId={['r1', 'r2']} scope={{ rowProfiles: {} }} onClose={vi.fn()} onExported={vi.fn()} /></>);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 4 rows' }));
    expect(await screen.findByText('Exported 1 of 2 runs · 1 failed: quota')).toBeTruthy();
    expect(api.exportJobApplySheet).toHaveBeenCalledTimes(4);
  });
});
