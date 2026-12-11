// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { ApiError } from '../api/client';
import AccountEdit from './AccountEdit';

const api = vi.hoisted(() => ({ getAccount: vi.fn(), updateAccount: vi.fn(), getResumeLimits: vi.fn(), createAccount: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../components/ResumesSection', () => ({ default: () => <p>Resumes section</p> }));
vi.mock('../components/profiles/ProfileMetricsPanel', () => ({ default: () => null }));
vi.mock('../components/profiles/ExperienceEditor', () => ({ default: () => null }));
vi.mock('../components/profiles/StoriesEditor', () => ({ default: () => null }));
vi.mock('../components/promptEval/PromptEvalBlock', () => ({ default: () => null }));
vi.mock('../components/prompts/ResumeUnitsEditor', () => ({ default: () => null }));

const account = { _id: 'a1', name: 'Ana', country: '', region: '', resumePrompts: [], defaultPromptId: null, screeningPrompt: '', coverLetterPrompt: '', resumes: [] };
const renderAt = (url: string) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/accounts/:id" element={<AccountEdit />} />
        <Route path="/accounts" element={<p>Profiles list</p>} />
      </Routes>
    </MemoryRouter>
  </SWRConfig>,
);

beforeEach(() => {
  api.getAccount.mockResolvedValue(account);
  api.updateAccount.mockImplementation(async (_id: string, body: object) => ({ ...account, ...body }));
  api.getResumeLimits.mockResolvedValue({ promptMaxChars: 30000 });
  window.localStorage.clear();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Profile details save as they change', () => {
  it('Region shows the pick at once, is disabled while it saves, and sends one request', async () => {
    let release: () => void = () => {};
    api.updateAccount.mockImplementation((_id: string, body: object) => new Promise((resolve) => {
      release = () => resolve({ ...account, ...body });
    }));
    renderAt('/accounts/a1');
    const region = (await screen.findByLabelText(/^Region/)) as HTMLSelectElement;
    fireEvent.change(region, { target: { value: 'US' } });
    expect(region.value).toBe('US');
    expect(region.disabled).toBe(true);
    expect(screen.getByText(/Saving region/)).toBeTruthy();
    expect(api.updateAccount).toHaveBeenCalledTimes(1);
    expect(api.updateAccount).toHaveBeenCalledWith('a1', { region: 'US' });

    release();
    await waitFor(() => expect(region.disabled).toBe(false));
    expect(region.value).toBe('US');
  });

  it('a failed Region save puts the saved value back', async () => {
    api.updateAccount.mockRejectedValue(new Error('Region is locked'));
    renderAt('/accounts/a1');
    const region = (await screen.findByLabelText(/^Region/)) as HTMLSelectElement;
    fireEvent.change(region, { target: { value: 'EU' } });
    await waitFor(() => expect(region.disabled).toBe(false));
    expect(region.value).toBe('');
  });

  it('only the latest rename updates the page when two renames overlap', async () => {
    const releases: (() => void)[] = [];
    api.updateAccount.mockImplementation((_id: string, body: { name: string }) => new Promise((resolve) => {
      releases.push(() => resolve({ ...account, ...body }));
    }));
    renderAt('/accounts/a1');
    const name = (await screen.findByLabelText('Profile name')) as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Ana Backend' } });
    fireEvent.blur(name);
    fireEvent.change(name, { target: { value: 'Ana Platform' } });
    fireEvent.blur(name);
    expect(api.updateAccount).toHaveBeenCalledTimes(2);
    releases[1](); // the newer rename answers first
    releases[0](); // then the older one: it must not put "Ana Backend" back
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ana Platform'));
    await new Promise((r) => setTimeout(r, 20));
    expect(name.value).toBe('Ana Platform');
  });
});

describe('Loading a profile', () => {
  it('a server error shows Retry on the page instead of leaving it', async () => {
    api.getAccount
      .mockRejectedValueOnce(new ApiError(500, null, 'Internal Server Error'))
      .mockResolvedValue(account);
    renderAt('/accounts/a1');
    expect(await screen.findByText("Couldn't load this profile")).toBeTruthy();
    expect(screen.queryByText('Profiles list')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Resumes section')).toBeTruthy();
  });

  it('a profile that is gone (404) still goes back to the list', async () => {
    api.getAccount.mockRejectedValue(new ApiError(404, null, 'not found'));
    renderAt('/accounts/a1');
    expect(await screen.findByText('Profiles list')).toBeTruthy();
  });
});

describe('New profile', () => {
  it('Enter in the name submits the form, and an empty name is explained under the field', async () => {
    api.createAccount.mockResolvedValue({ _id: 'a9', name: 'QA' });
    renderAt('/accounts/new');
    const name = screen.getByLabelText(/^Profile name/) as HTMLInputElement;
    fireEvent.submit(name.closest('form')!);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a profile name.')).toBeTruthy();
    expect(api.createAccount).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'QA' } });
    fireEvent.submit(name.closest('form')!);
    await waitFor(() => expect(api.createAccount).toHaveBeenCalledWith({ name: 'QA' }));
  });
});
