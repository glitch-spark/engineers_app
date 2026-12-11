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
  stopPromptEvalRun: vi.fn(),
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

describe('Stopping a run from the list', () => {
  const live = (id: string, label: string) => ({ ...evalRun(id, 'a1', label), status: 'running', counts: { total: 5, done: 2, failed: 0 } });
  const ended = (id: string, label: string) => ({ ...evalRun(id, 'a1', label), status: 'stopped', counts: { total: 5, done: 2, failed: 3 } });

  beforeEach(() => {
    auth.user = { id: 'admin1', role: 'staff' };
  });

  it('puts a Stop button on running rows only, next to Open', async () => {
    api.listPromptEvalRuns.mockResolvedValue({ runs: [live('r1', 'Baseline'), evalRun('r2', 'a1', 'Shorter bullets')], pagination: {} });
    renderPage();
    const stop = await screen.findByRole('button', { name: 'Stop run Baseline' });
    expect(within(stop.closest('tr')!).getByRole('link', { name: 'Open run Baseline' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stop run Shorter bullets' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open run Shorter bullets' })).toBeTruthy();
  });

  it('asks, stops through the dialog, shows the row as stopped and moves the focus to its Open link', async () => {
    let runs = [live('r1', 'Baseline'), evalRun('r2', 'a1', 'Shorter bullets')];
    api.listPromptEvalRuns.mockImplementation(async () => ({ runs, pagination: {} }));
    api.stopPromptEvalRun.mockImplementation(async () => {
      runs = [ended('r1', 'Baseline'), runs[1]];
      return runs[0];
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run Baseline' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop run' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop run Baseline' })).toBeNull());
    expect(api.stopPromptEvalRun).toHaveBeenCalledTimes(1);
    expect(api.stopPromptEvalRun).toHaveBeenCalledWith('r1');
    expect(toast.success).toHaveBeenCalledWith('Run stopped');
    expect(within(screen.getByRole('link', { name: 'Open run Baseline' }).closest('tr')!).getByText('Stopped')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Open run Baseline' })));
  });

  it('leaves the run running and says why when the stop fails', async () => {
    api.listPromptEvalRuns.mockResolvedValue({ runs: [live('r1', 'Baseline')], pagination: {} });
    api.stopPromptEvalRun.mockRejectedValue(new ApiError(500, null, 'HTTP 500'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop run Baseline' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop this run?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop run' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stop this run?' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Stop run Baseline' })).toBeTruthy();
  });
});
