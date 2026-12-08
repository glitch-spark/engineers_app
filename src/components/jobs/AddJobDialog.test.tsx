// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AddJobDialog from './AddJobDialog';

const api = vi.hoisted(() => ({
  addJob: vi.fn(), importJobSheet: vi.fn(), getJobRow: vi.fn(), tailorJobApplyRow: vi.fn(), updateJobApplyRowInfo: vi.fn(), previewJobSheet: vi.fn(),
}));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const prof = (accountId: string, state: string) => ({ accountId, name: accountId, state, score: null, file: null, tailoredJobId: null, appliedAt: null });
const item = (profiles: unknown[], extra = {}) => ({ rowId: 'r1', url: 'https://x/a', company: '', title: '', location: '', postedDate: null, companySize: null, checks: [], topScore: null, origin: 'added', hidden: false, profiles, ...extra });
const scored = item([prof('a', 'needs_tailor'), prof('b', 'low'), { ...prof('g', 'needs_tailor'), appliedAt: '2026-12-07T10:00:00' }, prof('c', 'fixed'), prof('d', 'tailored'), prof('e', 'no_fit'), prof('f', 'not_eligible')], { topScore: 70 });

const renderDialog = () => {
  const onAdded = vi.fn(), onClose = vi.fn();
  render(<AddJobDialog open day="2026-12-07" onClose={onClose} onAdded={onAdded} />);
  return { onAdded, onClose };
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };

beforeEach(() => {
  api.addJob.mockResolvedValue({ rowId: 'r1', runId: 'run1', day: '2026-12-07' });
  api.getJobRow.mockResolvedValue(scored);
  api.tailorJobApplyRow.mockResolvedValue({ tailored: {} });
  api.updateJobApplyRowInfo.mockResolvedValue({});
  api.importJobSheet.mockResolvedValue({ added: 3, skipped: 1, day: '2026-12-07' });
  api.previewJobSheet.mockResolvedValue({ title: 'Sheet', total: 4, withDescription: 2, urlOnly: 2 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('AddJobDialog', () => {
  it('rejects a non-http link without a request', async () => {
    renderDialog();
    expect(screen.getByText('Only you see added jobs')).toBeTruthy();
    type(/Job link/, 'ftp://x/a');
    await click('Add');
    expect(screen.getByRole('alert').textContent).toMatch(/http/);
    expect(api.addJob).not.toHaveBeenCalled();
  });

  it('Add with a description sends it and closes without polling or tailoring', async () => {
    const { onAdded, onClose } = renderDialog();
    type(/Job link/, ' https://x/a ');
    type(/Company/, 'Acme');
    type(/Description/, 'Build things.');
    await click('Add');
    expect(api.addJob).toHaveBeenCalledWith('2026-12-07', { url: 'https://x/a', company: 'Acme', description: 'Build things.' });
    expect(api.getJobRow).not.toHaveBeenCalled();
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for the description when the job cannot be fetched, then saves it on the same row', async () => {
    api.getJobRow.mockResolvedValue(item([prof('a', 'not_eligible')], { checks: ['needs description'] }));
    const { onAdded } = renderDialog();
    type(/Job link/, 'https://x/a');
    await click('Add');
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/description/i);
    await click('Add');
    expect(api.addJob).toHaveBeenCalledTimes(1);
    expect(api.updateJobApplyRowInfo).not.toHaveBeenCalled();
    type(/Description/, 'Pasted text');
    await click('Add');
    expect(api.addJob).toHaveBeenCalledTimes(1);
    expect(api.updateJobApplyRowInfo).toHaveBeenCalledWith('r1', { jdText: 'Pasted text' });
    expect(onAdded).toHaveBeenCalledTimes(1);
  });

  it('closing after a successful add still refreshes the list', async () => {
    api.getJobRow.mockResolvedValue(item([prof('a', 'not_eligible')], { checks: ['needs description'] }));
    const { onAdded, onClose } = renderDialog();
    type(/Job link/, 'https://x/a');
    await click('Add');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onAdded).toHaveBeenCalledWith('2026-12-07');
    expect(onClose).toHaveBeenCalled();
  });

  it('Add & tailor now waits for the row to be scored, then tailors once per tailorable profile only', async () => {
    vi.useFakeTimers();
    api.getJobRow.mockResolvedValueOnce(item([prof('a', 'not_eligible')])).mockResolvedValue(scored);
    const { onAdded } = renderDialog();
    type(/Job link/, 'https://x/a');
    await click('Add & tailor now');
    expect(api.tailorJobApplyRow).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(api.tailorJobApplyRow.mock.calls).toEqual([['r1', { accountId: 'a' }], ['r1', { accountId: 'b' }]]);
    expect(onAdded).toHaveBeenCalledTimes(1);
  });

  it('gives up polling after about a minute with a message and no tailoring', async () => {
    vi.useFakeTimers();
    api.getJobRow.mockResolvedValue(item([prof('a', 'not_eligible')]));
    const { onAdded } = renderDialog();
    type(/Job link/, 'https://x/a');
    await click('Add & tailor now');
    await act(async () => { await vi.advanceTimersByTimeAsync(70_000); });
    expect(api.getJobRow.mock.calls.length).toBeLessThanOrEqual(32);
    expect(api.tailorJobApplyRow).not.toHaveBeenCalled();
    expect(onAdded).toHaveBeenCalledTimes(1);
  });

  it('previews a sheet link, then imports and reports added / skipped', async () => {
    const { onAdded } = renderDialog();
    fireEvent.click(screen.getByRole('tab', { name: 'Import sheet (backup)' }));
    type(/Sheet link/, 'https://docs.google.com/spreadsheets/d/1/edit');
    await click('Preview');
    expect(api.previewJobSheet).toHaveBeenCalledWith({ sheetUrl: 'https://docs.google.com/spreadsheets/d/1/edit' });
    await click('Import 4 jobs');
    const form = api.importJobSheet.mock.calls[0][1] as FormData;
    expect(api.importJobSheet.mock.calls[0][0]).toBe('2026-12-07');
    expect(form.get('sheetUrl')).toBe('https://docs.google.com/spreadsheets/d/1/edit');
    expect(screen.getByText('Added 3 / skipped 1')).toBeTruthy();
    expect(onAdded).not.toHaveBeenCalled();
    await click('Done');
    expect(onAdded).toHaveBeenCalledTimes(1);
  });
});
