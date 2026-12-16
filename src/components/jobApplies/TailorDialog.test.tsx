// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ tailorAllJobApplies: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../../lib/useModelChoice', () => ({
  useModelChoice: () => ({ providers: [], provider: '', setProvider: vi.fn(), options: [], value: '', setValue: vi.fn(), loading: false }),
}));

import TailorDialog from './TailorDialog';

const MODEL = { providers: [], provider: '', setProvider: vi.fn(), options: [], value: '', setValue: vi.fn(), loading: false };
const props = () => ({
  open: true,
  runId: 'r1',
  profiles: [{ accountId: 'a1', name: 'Alice' }],
  rowIds: null,
  resumeModel: MODEL,
  onClose: vi.fn(),
  onStarted: vi.fn(),
});

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('a failed count says so with Retry and keeps Tailor disabled until a real count', async () => {
  api.tailorAllJobApplies.mockRejectedValueOnce(new Error('The count timed out')).mockResolvedValueOnce({ queued: 3, skippedCap: 0, skipped: 0 });
  render(<TailorDialog {...props()} />);
  const dialog = await screen.findByRole('dialog');
  const alert = await within(dialog).findByRole('alert');
  expect(alert.textContent).toContain("Couldn't count the resumes to tailor");
  expect(dialog.textContent).not.toContain('Nothing to tailor');
  expect((within(dialog).getByRole('button', { name: 'Start tailoring' }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  const tailor = await within(dialog).findByRole('button', { name: 'Tailor 3' });
  expect((tailor as HTMLButtonElement).disabled).toBe(false);
  expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(2);
  expect(api.tailorAllJobApplies.mock.calls.every((c) => c[1].dryRun === true)).toBe(true);
});

it('stays open with the error when starting fails, and reports a start', async () => {
  api.tailorAllJobApplies
    .mockResolvedValueOnce({ queued: 2, skippedCap: 0, skipped: 0 })
    .mockRejectedValueOnce(new Error('Daily limit reached'))
    .mockResolvedValueOnce({ queued: 2, skippedCap: 0, skipped: 0 });
  const p = props();
  render(<TailorDialog {...p} />);
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Tailor 2' }));
  expect((await within(dialog).findByRole('alert')).textContent).toContain('Daily limit reached');
  expect(p.onClose).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Tailor 2' }));
  await waitFor(() => expect(p.onStarted).toHaveBeenCalledWith({ queued: 2, skippedCap: 0, skipped: 0 }));
  expect(p.onClose).toHaveBeenCalled();
  expect(api.tailorAllJobApplies.mock.calls.at(-1)?.[1]).toMatchObject({ accountIds: ['a1'], coverLetter: false });
  expect(api.tailorAllJobApplies.mock.calls.at(-1)?.[1].dryRun).toBeUndefined();
});
