// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { ApiError } from '../api/client';

const api = vi.hoisted(() => ({
  listPromptEvalRuns: vi.fn(),
  lookupAccounts: vi.fn(),
  lookupUsers: vi.fn(),
  deletePromptEvalRun: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const auth = vi.hoisted(() => ({ user: { id: 'admin1', role: 'admin' } as { id: string; role: string } }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../components/promptEval/NewEvalPanel', () => ({ default: () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

import ResumePromptEvalPage from './ResumePromptEval';

const evalRun = (id: string, accountId: string, label: string) => ({
  _id: id,
  userId: 'admin1',
  accountId,
  accountName: accountId === 'a1' ? 'Ana Backend' : 'Ivy QA',
  label,
  promptBody: '',
  promptSource: 'custom',
  status: 'done',
  startedAt: '2026-12-11T10:54:26.225000',
  rows: [],
  counts: { total: 5, done: 5, failed: 0 },
  avgMatch: 81,
  avgBelievability: 88,
  roleScores: {},
  totalCostUsd: 0.07,
  cachedRows: 0,
  cachedJudgeRows: 0,
  createdAt: '2026-12-11T10:54:26.232000',
  updatedAt: '2026-12-11T10:54:31.923000',
});

function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>
      <MemoryRouter initialEntries={['/resume/eval']}>
        <Routes>
          <Route path="/resume/eval" element={<ResumePromptEvalPage />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  auth.user = { id: 'admin1', role: 'admin' };
  api.lookupUsers.mockResolvedValue({ users: [{ _id: 'ivy', name: 'Ivy Manager', role: 'staff', isActive: true }] });
  api.lookupAccounts.mockResolvedValue({
    accounts: [
      { _id: 'a1', name: 'Ana Backend', createdBy: 'admin1' },
      { _id: 'a2', name: 'Ivy QA', createdBy: 'ivy' },
    ],
  });
  api.listPromptEvalRuns.mockResolvedValue({ runs: [evalRun('r1', 'a1', 'Baseline'), evalRun('r2', 'a1', 'Shorter bullets')], pagination: {} });
  api.deletePromptEvalRun.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Prompt tests runs list', () => {
  it('says whose runs are hidden when the default teammate has none, and offers all users', async () => {
    renderPage();
    expect(await screen.findByText('No runs for Ivy Manager yet')).toBeTruthy();
    expect(screen.queryByText('No evals yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all users' }));
    expect(await screen.findByText('Baseline')).toBeTruthy();
  });

  it('shows an error with Retry, not "No evals yet", when the runs fail to load', async () => {
    auth.user = { id: 'admin1', role: 'staff' };
    api.listPromptEvalRuns.mockRejectedValueOnce(new ApiError(500, null, 'HTTP 500'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load the eval runs")).toBeTruthy();
    expect(screen.queryByText('No evals yet')).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Baseline')).toBeTruthy();
  });

  it('deletes a run through the in-app dialog and moves the focus to the next run', async () => {
    auth.user = { id: 'admin1', role: 'staff' };
    let runs = [evalRun('r1', 'a1', 'Baseline'), evalRun('r2', 'a1', 'Shorter bullets')];
    api.listPromptEvalRuns.mockImplementation(async () => ({ runs, pagination: {} }));
    api.deletePromptEvalRun.mockImplementation(async () => {
      runs = runs.slice(1);
      return { ok: true };
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run Baseline' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete run' }));
    await waitFor(() => expect(screen.queryByText('Baseline')).toBeNull());
    expect(api.deletePromptEvalRun).toHaveBeenCalledWith('r1');
    expect(toast.success).toHaveBeenCalledWith('Run deleted');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete run Shorter bullets' })));
  });
});
