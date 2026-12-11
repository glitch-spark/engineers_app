// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { ApiError } from '../../api/client';
import type { PromptEvalRow, PromptEvalRun } from '../../api/endpoints';

const api = vi.hoisted(() => ({ getPromptEvalRun: vi.fn(), deletePromptEvalRun: vi.fn(), stopPromptEvalRun: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<typeof import('../../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});
// The radar draws with recharts (needs a laid-out SVG); the rows and the status line are what is under test.
vi.mock('./RoleRadar', () => ({ default: () => null, MetricToggle: () => null }));

import RunDetail from './RunDetail';

const row = (over: Partial<PromptEvalRow> = {}): PromptEvalRow => ({
  jdId: 'j1',
  role: 'backend',
  jdTitle: 'API engineer',
  jdCompany: 'Acme',
  status: 'done',
  genFallbackUsed: false,
  genCached: false,
  judgeFallbackUsed: false,
  judgeCached: false,
  verdict: { matchScore: 82, believabilityScore: 90 } as PromptEvalRow['verdict'],
  ...over,
});

const run = (over: Partial<PromptEvalRun> = {}): PromptEvalRun => ({
  _id: 'r1',
  userId: 'u1',
  accountId: 'a1',
  accountName: 'Ana Backend',
  label: 'Baseline',
  promptBody: 'Tailor it.',
  promptSource: 'custom',
  status: 'done',
  startedAt: '2026-12-11T10:54:26.225000',
  rows: [row()],
  counts: { total: 1, done: 1, failed: 0 },
  avgMatch: 82,
  avgBelievability: 90,
  roleScores: {},
  totalCostUsd: 0.01,
  cachedRows: 0,
  cachedJudgeRows: 0,
  createdAt: '2026-12-11T10:54:26.232000',
  updatedAt: '2026-12-11T10:54:31.923000',
  ...over,
});

function renderRun() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, focusThrottleInterval: 0 }}>
      <MemoryRouter>
        <RunDetail runId="r1" onRerun={vi.fn()} />
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Run detail', () => {
  it('keeps each row a table row with its cells, and opens it with a real button', async () => {
    api.getPromptEvalRun.mockResolvedValue(run());
    renderRun();
    const open = await screen.findByRole('button', { name: 'API engineer' });
    const tr = open.closest('tr')!;
    expect(tr.getAttribute('role')).toBeNull();
    expect(tr.hasAttribute('tabindex')).toBe(false);
    expect(within(tr).getAllByRole('cell').length).toBeGreaterThan(5);
    expect(within(tr).getByText('82')).toBeTruthy();

    fireEvent.click(open);
    expect(await screen.findByRole('dialog', { name: 'API engineer · Acme' })).toBeTruthy();
  });

  it('announces the progress and then the finish through one status line that stays mounted', async () => {
    api.getPromptEvalRun.mockResolvedValue(
      run({ status: 'running', counts: { total: 2, done: 1, failed: 0 }, rows: [row(), row({ jdId: 'j2', jdTitle: 'Platform engineer', status: 'generating', verdict: null })] }),
    );
    renderRun();
    await screen.findByText('Run in progress, 1 of 2 done.');
    const status = screen.getByText('Run in progress, 1 of 2 done.');
    expect(status.getAttribute('role')).toBe('status');

    api.getPromptEvalRun.mockResolvedValue(run({ counts: { total: 2, done: 2, failed: 0 }, avgMatch: 80, avgBelievability: 88 }));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(status.textContent).toBe('Run finished: average match 80, believability 88.'));
    expect(status.isConnected).toBe(true);
  });

  it('shows an error with Retry when the run fails to load, and "Run not found" only for a missing run', async () => {
    api.getPromptEvalRun.mockRejectedValueOnce(new ApiError(500, null, 'HTTP 500'));
    renderRun();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load this run")).toBeTruthy();
    expect(screen.queryByText('Run not found')).toBeNull();
    api.getPromptEvalRun.mockResolvedValueOnce(run());
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'API engineer' })).toBeTruthy();
    cleanup();

    api.getPromptEvalRun.mockRejectedValueOnce(new ApiError(404, null, 'Not found'));
    renderRun();
    expect(await screen.findByText('Run not found')).toBeTruthy();
  });
});

describe('Stopping a run', () => {
  const running = () =>
    run({
      status: 'running',
      counts: { total: 3, done: 1, failed: 0 },
      avgMatch: null,
      avgBelievability: null,
      rows: [row(), row({ jdId: 'j2', jdTitle: 'Platform engineer', status: 'generating', verdict: null })],
    });
  const stopped = () =>
    run({
      status: 'stopped',
      error: 'Stopped by user',
      counts: { total: 3, done: 1, failed: 2 },
      rows: [row(), row({ jdId: 'j2', jdTitle: 'Platform engineer', status: 'failed', error: 'Stopped by user', verdict: null })],
    });

  it('offers Stop run only while the run is running', async () => {
    api.getPromptEvalRun.mockResolvedValue(running());
    renderRun();
    expect(await screen.findByRole('button', { name: 'Stop run' })).toBeTruthy();
    cleanup();
    api.getPromptEvalRun.mockResolvedValue(run());
    renderRun();
    await screen.findByRole('button', { name: 'Re-run with same settings' });
    expect(screen.queryByRole('button', { name: 'Stop run' })).toBeNull();
  });

  it('asks first, stops through a busy dialog, then shows the run as stopped and puts the focus on the next action', async () => {
    api.getPromptEvalRun.mockResolvedValue(running());
    let finish!: (r: PromptEvalRun) => void;
    api.stopPromptEvalRun.mockReturnValue(new Promise<PromptEvalRun>((r) => (finish = r)));
    renderRun();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    expect(dialog.textContent).toContain('Rows that already finished keep their scores');
    expect(api.stopPromptEvalRun).not.toHaveBeenCalled();

    const confirmButton = within(dialog).getByRole('button', { name: 'Stop run' });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton); // a second click is ignored
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Stopping…' }).getAttribute('aria-busy')).toBe('true'));
    expect(api.stopPromptEvalRun).toHaveBeenCalledTimes(1);
    expect(api.stopPromptEvalRun).toHaveBeenCalledWith('r1');

    await act(async () => finish(stopped()));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stop this run?' })).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Run stopped');
    expect(screen.getByText('Stopped')).toBeTruthy(); // the status badge
    expect(screen.queryByRole('button', { name: 'Stop run' })).toBeNull();
    expect(screen.getByText('Run stopped: 1 of 3 done.').getAttribute('role')).toBe('status');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Re-run with same settings' })));
    // "Stopped by user" is a note, not a red error.
    expect(screen.getByText('Stopped by user', { selector: 'p' }).className).not.toContain('text-red');
  });

  it('does nothing when the question is cancelled', async () => {
    api.getPromptEvalRun.mockResolvedValue(running());
    renderRun();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stop this run?' })).toBeNull());
    expect(api.stopPromptEvalRun).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Stop run' })).toBeTruthy();
  });

  it('keeps the dialog open with the reason when the stop fails, and the run keeps running', async () => {
    api.getPromptEvalRun.mockResolvedValue(running());
    api.stopPromptEvalRun.mockRejectedValue(new ApiError(500, null, 'HTTP 500'));
    renderRun();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop run' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Stop this run?' })).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText('Running')).toBeTruthy();
  });

  it('says so when the run ended on its own before the stop arrived', async () => {
    api.getPromptEvalRun.mockResolvedValue(running());
    api.stopPromptEvalRun.mockResolvedValue(run({ counts: { total: 3, done: 3, failed: 0 } })); // status "done", unchanged
    renderRun();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop run' }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('This run had already finished'));
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Running')).toBeNull()); // the badge now says Done
    expect(screen.queryByRole('button', { name: 'Stop run' })).toBeNull();
  });
});
