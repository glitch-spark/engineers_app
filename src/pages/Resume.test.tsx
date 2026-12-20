// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { ApiError } from '../api/client';

const api = vi.hoisted(() => ({
  lookupAccounts: vi.fn(),
  getProfile: vi.fn(),
  listResumeJobs: vi.fn(),
  enqueueResumeJob: vi.fn(),
  listResumeModels: vi.fn(),
}));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'staff' } }) }));
vi.mock('../components/jobApplies/PromptCell', () => ({ UnitDetails: () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

import ResumeGeneratorPage from './Resume';

const profile = (id: string, name: string) => ({ _id: id, name, createdBy: 'u1', hasTemplate: true, hasPrompt: true });

function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>
      <MemoryRouter initialEntries={['/resume']}>
        <ResumeGeneratorPage />
      </MemoryRouter>
    </SWRConfig>,
  );
}

const fillJob = () => {
  fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: 'Acme' } });
  fireEvent.change(screen.getByLabelText(/^Job description/), { target: { value: 'Build APIs in Go.' } });
};

beforeEach(() => {
  localStorage.clear();
  api.lookupAccounts.mockResolvedValue({ accounts: [profile('a1', 'Ana Backend'), profile('a2', 'Bob Frontend')] });
  api.getProfile.mockResolvedValue({ user: { resumePromptBody: 'Global prompt' } });
  api.listResumeJobs.mockResolvedValue({ jobs: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0, hasNext: false, hasPrev: false } });
  api.listResumeModels.mockResolvedValue({ models: [], providers: [], defaultId: null });
  api.enqueueResumeJob.mockResolvedValue({ jobId: 'j1', status: 'queued' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Tailor resume: Generate', () => {
  it('shows each profile as a card with its prompt and template on one line each, ticked or not', async () => {
    const units = [
      { id: 'p1', name: 'Default', hasTemplate: true, templateName: 'matthew-beary-resume-header-fix-final-v3.html' },
      { id: 'p2', name: 'Backend heavy prompt for platform roles', hasTemplate: true, templateName: 'backend-two-column.html' },
    ];
    api.lookupAccounts.mockResolvedValue({ accounts: [{ ...profile('a1', 'Ana Backend'), defaultPromptId: 'p1', units }, profile('a2', 'Bob Frontend')] });
    renderPage();
    const group = await screen.findByRole('group', { name: /^Profiles/ });
    const cards = within(group).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    const ana = cards[0];
    const prompt = within(ana).getByText('Default');
    expect(prompt.getAttribute('title')).toBe('Template-Prompt: Default');
    expect(prompt.className).toContain('truncate');
    const template = within(ana).getByText('matthew-beary-resume-header-fix-final-v3.html');
    expect(template.getAttribute('title')).toBe('matthew-beary-resume-header-fix-final-v3.html');
    expect(template.className).toContain('truncate');
    expect(within(ana).queryByRole('combobox')).toBeNull(); // the picker shows once the card is ticked

    const box = within(ana).getByRole('checkbox', { name: 'Ana Backend' }) as HTMLInputElement;
    fireEvent.click(box);
    const picker = within(ana).getByRole('combobox', { name: 'Template-Prompt for Ana Backend' });
    fireEvent.change(picker, { target: { value: 'p2' } });
    expect(box.checked).toBe(true); // changing the prompt doesn't untick the card
    expect(within(ana).getByText('backend-two-column.html')).toBeTruthy();
  });

  it('keeps the form and says why when queueing fails, leaving only the failed profiles ticked', async () => {
    localStorage.setItem('resume-gen-accountIds', JSON.stringify(['a1', 'a2']));
    api.enqueueResumeJob.mockImplementation(async ({ accountId }: { accountId: string }) => {
      if (accountId === 'a2') throw new ApiError(403, null, 'This profile is archived.');
      return { jobId: 'j1', status: 'queued' };
    });
    renderPage();
    await screen.findByText('Bob Frontend');
    fillJob();
    fireEvent.click(screen.getByRole('button', { name: 'Generate (2)' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Bob Frontend: This profile is archived.')).toBeTruthy();
    expect((screen.getByLabelText(/^Job description/) as HTMLTextAreaElement).value).toBe('Build APIs in Go.');
    expect((screen.getByLabelText(/^Company/) as HTMLInputElement).value).toBe('Acme');
    expect((screen.getByRole('checkbox', { name: 'Ana Backend' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'Bob Frontend' }) as HTMLInputElement).checked).toBe(true);
    expect(toast.warn).toHaveBeenCalledWith('1 queued, 1 failed. The failed profiles are still ticked; try again.');
  });

  it('clears the job once everything is queued', async () => {
    localStorage.setItem('resume-gen-accountIds', JSON.stringify(['a1']));
    renderPage();
    await screen.findByText('Ana Backend');
    fillJob();
    fireEvent.click(screen.getByRole('button', { name: 'Generate (1)' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 resume queued — track it in Generated resumes'));
    expect((screen.getByLabelText(/^Job description/) as HTMLTextAreaElement).value).toBe('');
  });

  it('sends one request on a double click', async () => {
    localStorage.setItem('resume-gen-accountIds', JSON.stringify(['a1']));
    let release!: () => void;
    api.enqueueResumeJob.mockReturnValue(new Promise((r) => { release = () => r({ jobId: 'j1', status: 'queued' }); }));
    renderPage();
    await screen.findByText('Ana Backend');
    fillJob();
    const generate = screen.getByRole('button', { name: 'Generate (1)' });
    fireEvent.click(generate);
    fireEvent.click(generate);
    await waitFor(() => expect(api.enqueueResumeJob).toHaveBeenCalledTimes(1));
    expect(generate.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(generate);
    await act(async () => release());
    expect(api.enqueueResumeJob).toHaveBeenCalledTimes(1);
  });

  it('asks in an in-app dialog before queueing a company it already has resumes for', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    localStorage.setItem('resume-gen-accountIds', JSON.stringify(['a1']));
    api.listResumeJobs.mockResolvedValue({ jobs: [{ _id: 'old', companyName: 'acme' }, { _id: 'old2', companyName: 'Acme' }], pagination: {} });
    renderPage();
    await screen.findByText('Ana Backend');
    fillJob();
    fireEvent.click(screen.getByRole('button', { name: 'Generate (1)' }));

    const dialog = await screen.findByRole('dialog', { name: 'Queue another resume for Acme?' });
    expect(within(dialog).getByText('Ana Backend: 2 resumes')).toBeTruthy();
    expect(api.enqueueResumeJob).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Queue anyway' }));
    await waitFor(() => expect(api.enqueueResumeJob).toHaveBeenCalledTimes(1));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('puts focus back on Generate after the duplicate question is answered', async () => {
    localStorage.setItem('resume-gen-accountIds', JSON.stringify(['a1']));
    api.listResumeJobs.mockResolvedValue({ jobs: [{ _id: 'old', companyName: 'Acme' }], pagination: {} });
    renderPage();
    await screen.findByText('Ana Backend');
    fillJob();
    const generate = screen.getByRole('button', { name: 'Generate (1)' });
    generate.focus();
    fireEvent.click(generate);
    const dialog = await screen.findByRole('dialog', { name: 'Queue another resume for Acme?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue another resume for Acme?' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Generate (1)' })));
  });

  it('shows an error with Retry, not "no profiles", when the profiles fail to load', async () => {
    api.lookupAccounts.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load your profiles")).toBeTruthy();
    expect(screen.queryByText(/don't own any profiles/i)).toBeNull();
    expect(screen.queryByText('No profiles yet')).toBeNull();

    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Ana Backend')).toBeTruthy();
  });
});
