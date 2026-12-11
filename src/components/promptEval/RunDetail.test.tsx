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

const api = vi.hoisted(() => ({ getPromptEvalRun: vi.fn(), deletePromptEvalRun: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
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
