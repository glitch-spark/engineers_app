// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

// An API base URL keeps the client's dev-mode warning (via notify → api/client) out of the test output.
vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { ApiError } from '../api/client';
import type { ResumeJob } from '../api/endpoints';

const api = vi.hoisted(() => ({
  listResumeJobs: vi.fn(),
  lookupAccounts: vi.fn(),
  getResumeJob: vi.fn(),
  deleteResumeJob: vi.fn(),
  retryResumeJob: vi.fn(),
  saveResumeJobs: vi.fn(),
  downloadResumeJob: vi.fn(),
  bulkDownloadResumeJobs: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'staff' } }) }));
vi.mock('../components/interview/ApplicationQuestions', () => ({
  LlmProviderBadge: () => null,
  CoverLetterSection: () => null,
  AnswersSection: () => null,
  AskForm: () => null,
}));
vi.mock('../components/jobApplies/Suggestions', () => ({ TailoredScore: () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

import GeneratedResumesPage from './Generated';

const job = (id: string, over: Partial<ResumeJob> = {}): ResumeJob => ({
  _id: id,
  userId: 'u1',
  accountId: 'a1',
  profileName: 'Ana Backend',
  companyName: `Company ${id}`,
  status: 'completed',
  step: 'done',
  hasPdf: true,
  source: 'generator',
  screeningQuestions: [],
  screeningPairs: [],
  createdAt: '2026-12-11T09:57:58.553000',
  completedAt: '2026-12-11T10:01:00.000000',
  ...over,
});

const page = (jobs: ResumeJob[], p = 1, totalPages = 1) => ({
  jobs,
  pagination: { page: p, limit: 20, total: totalPages * 20, totalPages, hasNext: p < totalPages, hasPrev: p > 1 },
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function renderPage(cache: Map<unknown, unknown> = new Map(), entry = '/resume/generated') {
  return render(
    <SWRConfig value={{ provider: () => cache as never, dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>
      <MemoryRouter initialEntries={[entry]}>
        <GeneratedResumesPage />
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  api.lookupAccounts.mockResolvedValue({ accounts: [] });
  api.saveResumeJobs.mockResolvedValue({ mode: 'zip', count: 1 });
  api.downloadResumeJob.mockResolvedValue(undefined);
  api.bulkDownloadResumeJobs.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Generated resumes list', () => {
  it('keeps the rows and the pager while the next page loads', async () => {
    const next = deferred<ReturnType<typeof page>>();
    api.listResumeJobs.mockImplementation(async (params: { page?: number }) =>
      (params.page ?? 1) === 1 ? page([job('p1a'), job('p1b')], 1, 2) : next.promise,
    );
    renderPage();
    await screen.findByText('Company p1a');

    const nextButton = screen.getByRole('button', { name: 'Next' });
    nextButton.focus();
    fireEvent.click(nextButton);
    await waitFor(() => expect(api.listResumeJobs).toHaveBeenCalledWith(expect.objectContaining({ page: 2 })));

    // The old rows stay (dimmed, busy), the pager stays and keeps the focus.
    expect(screen.getByText('Company p1a')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Generated resumes' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Generated resumes pagination' }).getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));

    await act(async () => next.resolve(page([job('p2a')], 2, 2)));
    await screen.findByText('Company p2a');
    expect(screen.queryByText('Company p1a')).toBeNull();
  });

  it('shows an error with Retry, not the empty text, when the list fails to load', async () => {
    api.listResumeJobs.mockRejectedValueOnce(new ApiError(500, null, 'HTTP 500'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load your generated resumes")).toBeTruthy();
    expect(screen.queryByText(/No resumes yet/)).toBeNull();

    api.listResumeJobs.mockResolvedValueOnce(page([job('back')]));
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await screen.findByText('Company back');
  });

  it('says so when nothing matches, and the empty list offers a way to generate one', async () => {
    api.listResumeJobs.mockResolvedValue(page([]));
    renderPage();
    expect(await screen.findByText('No resumes yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Generate a resume' }).getAttribute('href')).toBe('/resume');
  });
});

describe('Auto-download of finished resumes', () => {
  it('downloads a resume that finishes while the page is open, never older ones after a page change', async () => {
    let running = true;
    api.listResumeJobs.mockImplementation(async (params: { page?: number }) =>
      (params.page ?? 1) === 1
        ? page([job('old'), job('new', running ? { status: 'in_progress', step: 'generating_resume', completedAt: null } : {})], 1, 2)
        : page([job('older-1'), job('older-2')], 2, 2),
    );
    renderPage();
    await screen.findByText('Company new');
    expect(api.saveResumeJobs).not.toHaveBeenCalled();

    running = false;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(api.saveResumeJobs).toHaveBeenCalledTimes(1));
    expect(api.saveResumeJobs).toHaveBeenCalledWith([expect.objectContaining({ _id: 'new' })], { interactive: false });
    expect(screen.getByText('Company new resume completed, downloading.')).toBeTruthy();

    // Page 2 holds resumes that were done long ago: opening it downloads nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Company older-1');
    await act(async () => {});
    expect(api.saveResumeJobs).toHaveBeenCalledTimes(1);
    expect(api.downloadResumeJob).not.toHaveBeenCalled();
  });

  it('does not download a resume that was already done when the page opened, even if a cached list showed it running', async () => {
    const cache = new Map<unknown, unknown>();
    api.listResumeJobs.mockResolvedValue(page([job('r', { status: 'in_progress', step: 'rendering_pdf', completedAt: null })]));
    const first = renderPage(cache);
    await screen.findByText('Company r');
    first.unmount();

    // It finished while the user was elsewhere; the next visit starts from the cached (running) list.
    api.listResumeJobs.mockResolvedValue(page([job('r')]));
    renderPage(cache);
    await waitFor(() => expect(api.listResumeJobs).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getAllByText('Completed').length).toBeGreaterThan(0));
    await act(async () => {});
    expect(api.saveResumeJobs).not.toHaveBeenCalled();
    expect(api.downloadResumeJob).not.toHaveBeenCalled();
  });
});

describe('Downloads', () => {
  beforeEach(() => {
    api.listResumeJobs.mockResolvedValue(page([job('a'), job('b')]));
  });

  const selectBothAndDownload = async () => {
    renderPage();
    await screen.findByText('Company a');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all completed resumes on this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download (2)' }));
  };

  it('tells the truth about a folder download: how many were saved, where, and how many failed', async () => {
    api.saveResumeJobs.mockResolvedValue({ mode: 'folder', folder: 'Resumes', saved: 1, failed: 1, paths: ['Ana/A/Resume.pdf'], error: 'HTTP 500' });
    await selectBothAndDownload();
    await waitFor(() => expect(toast.warn).toHaveBeenCalledWith('Saved 1 of 2 resumes to Resumes/ — 1 failed'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says a zip when it was a zip, and nothing at all when the folder picker was cancelled', async () => {
    api.saveResumeJobs.mockResolvedValueOnce({ mode: 'zip', count: 2 });
    await selectBothAndDownload();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Downloaded 2 resumes as a zip'));
    cleanup();
    vi.clearAllMocks();

    api.listResumeJobs.mockResolvedValue(page([job('a'), job('b')]));
    api.saveResumeJobs.mockResolvedValueOnce({ mode: 'cancelled' });
    await selectBothAndDownload();
    await waitFor(() => expect(api.saveResumeJobs).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warn).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('sends one request on a double click', async () => {
    const pending = deferred<{ mode: 'zip'; count: number }>();
    api.saveResumeJobs.mockReturnValue(pending.promise);
    renderPage();
    await screen.findByText('Company a');
    const download = screen.getByRole('button', { name: 'Download PDF for Company a' });
    fireEvent.click(download);
    fireEvent.click(download);
    await waitFor(() => expect(download.getAttribute('aria-busy')).toBe('true'));
    expect(api.saveResumeJobs).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve({ mode: 'zip', count: 1 }));
  });
});

describe('Delete', () => {
  it('asks in an in-app dialog, asks again when an interview links the resume, and moves focus to the next row', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    let rows = [job('a'), job('b')];
    api.listResumeJobs.mockImplementation(async () => page(rows));
    api.deleteResumeJob.mockImplementation(async (_id: string, force?: boolean) => {
      if (!force) throw new ApiError(409, null, 'An interview with Company a uses this resume.');
      rows = [job('b')];
      return { ok: true };
    });
    renderPage();
    await screen.findByText('Company a');

    fireEvent.click(screen.getByRole('button', { name: 'Delete the Company a resume' }));
    let dialog = await screen.findByRole('dialog', { name: 'Delete this resume?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete resume' }));

    dialog = await screen.findByRole('dialog', { name: 'Resume linked to an interview' });
    expect(within(dialog).getByText('An interview with Company a uses this resume.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete anyway' }));

    await waitFor(() => expect(api.deleteResumeJob).toHaveBeenLastCalledWith('a', true));
    await waitFor(() => expect(screen.queryByText('Company a')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Resume deleted');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete the Company b resume' })));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});
