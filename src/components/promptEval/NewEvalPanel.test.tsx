// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { ApiError } from '../../api/client';

const api = vi.hoisted(() => ({
  lookupAccounts: vi.fn(),
  getProfile: vi.fn(),
  listEvalJds: vi.fn(),
  routeEvalJds: vi.fn(),
  listResumeModels: vi.fn(),
  getResumeLimits: vi.fn(),
  createPromptEvalRun: vi.fn(),
  updateAccount: vi.fn(),
}));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'staff' } }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<typeof import('../../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

import NewEvalPanel from './NewEvalPanel';

const units = {
  defaultUnitId: 'u1',
  units: [{ id: 'u1', name: 'Default', roles: [], body: 'Tailor it to the job.', hasTemplate: true, templateName: '' }],
  routes: [],
};

function renderPanel() {
  const onStarted = vi.fn();
  const onClose = vi.fn();
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>
      <MemoryRouter>
        <NewEvalPanel open accountId="a1" onClose={onClose} onStarted={onStarted} />
      </MemoryRouter>
    </SWRConfig>,
  );
  return { onStarted, onClose };
}

const runButton = () => screen.getByRole('button', { name: 'Run eval' }) as HTMLButtonElement;

beforeEach(() => {
  api.lookupAccounts.mockResolvedValue({ accounts: [{ _id: 'a1', name: 'Ana Backend', createdBy: 'u1', hasTemplate: true }] });
  api.getProfile.mockResolvedValue({ user: { resumePromptBody: '' } });
  api.listEvalJds.mockResolvedValue({
    roles: ['backend'],
    jds: [
      { _id: 'j1', role: 'backend', title: 'API engineer', company: 'Acme', text: 'Go and Postgres.' },
      { _id: 'j2', role: 'backend', title: 'Platform engineer', company: 'Beta', text: 'Kubernetes.' },
    ],
  });
  api.listResumeModels.mockResolvedValue({ models: [], providers: [], defaultId: null });
  api.getResumeLimits.mockResolvedValue({ promptMaxChars: 30000 });
  api.createPromptEvalRun.mockResolvedValue({ runId: 'r9', jdCount: 2 });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('New prompt eval panel', () => {
  it('keeps Run eval disabled, and says why, until the profile’s units have loaded', async () => {
    let release!: (v: typeof units) => void;
    api.routeEvalJds.mockReturnValue(new Promise((r) => { release = r; }));
    renderPanel();
    await screen.findByText('API engineer');
    expect(runButton().disabled).toBe(true);
    expect(screen.getByText('Loading the profile’s resume units…')).toBeTruthy();

    release(units);
    await waitFor(() => expect(runButton().disabled).toBe(false));
    fireEvent.click(runButton());
    await waitFor(() => expect(api.createPromptEvalRun).toHaveBeenCalledTimes(1));
  });

  it('does not start a run when Enter is pressed on a job description checkbox or a scope radio', async () => {
    api.routeEvalJds.mockResolvedValue(units);
    renderPanel();
    await screen.findByText('API engineer');
    await waitFor(() => expect(runButton().disabled).toBe(false));
    const box = screen.getAllByRole('checkbox')[0];
    // fireEvent returns false when the default action (implicit form submit) was cancelled.
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false);
    const radio = document.querySelector('input[type="radio"]') as HTMLInputElement;
    expect(fireEvent.keyDown(radio, { key: 'Enter' })).toBe(false);
    expect(api.createPromptEvalRun).not.toHaveBeenCalled();
  });

  it('shows an error with Retry instead of loading forever when the units fail to load', async () => {
    api.routeEvalJds.mockRejectedValueOnce(new ApiError(500, null, 'HTTP 500'));
    renderPanel();
    const title = await screen.findByText("Couldn't load this profile's resume units");
    expect(screen.queryByText('Loading resume units…')).toBeNull();
    expect(runButton().disabled).toBe(true);
    expect(screen.getByText("The profile's resume units didn't load.")).toBeTruthy();

    api.routeEvalJds.mockResolvedValue(units);
    fireEvent.click(within(title.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(runButton().disabled).toBe(false));
    expect(screen.getByLabelText('Prompt to evaluate')).toBeTruthy();
  });

  it('closes an untouched panel without asking, even when its prompt was prefilled from the global one', async () => {
    api.getProfile.mockResolvedValue({ user: { resumePromptBody: 'Global rules.' } });
    api.routeEvalJds.mockResolvedValue({ ...units, units: [{ ...units.units[0], body: '' }] });
    const { onClose } = renderPanel();
    await waitFor(() => expect((screen.getByLabelText('Prompt to evaluate') as HTMLTextAreaElement).value).toBe('Global rules.'));
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull();
  });

  it('asks before the footer Cancel throws typed work away', async () => {
    api.routeEvalJds.mockResolvedValue(units);
    const { onClose } = renderPanel();
    const prompt = (await screen.findByLabelText('Prompt to evaluate')) as HTMLTextAreaElement;
    await waitFor(() => expect(prompt.value).toBe('Tailor it to the job.'));
    fireEvent.change(prompt, { target: { value: 'Shorter bullets, please.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
