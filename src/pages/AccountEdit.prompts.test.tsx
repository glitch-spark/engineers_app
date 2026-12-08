// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import AccountEdit from './AccountEdit';

const api = vi.hoisted(() => ({ getAccount: vi.fn(), updateAccount: vi.fn(), getResumeLimits: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../components/ResumesSection', () => ({ default: () => <p>Resumes section</p> }));
vi.mock('../components/profiles/ProfileMetricsPanel', () => ({ default: () => null }));
vi.mock('../components/profiles/ExperienceEditor', () => ({ default: () => null }));
vi.mock('../components/profiles/StoriesEditor', () => ({ default: () => null }));
vi.mock('../components/promptEval/PromptEvalBlock', () => ({ default: () => null }));
vi.mock('../components/prompts/ResumeUnitsEditor', () => ({ default: ({ prompts }: { prompts: unknown[] }) => <p>{prompts.length} tailoring unit(s)</p> }));

const account = { _id: 'a1', name: 'Ana', resumePrompts: [{ id: 'u1', name: 'Backend', roles: ['backend'], body: 'Write well', templateHtml: '<p/>' }], defaultPromptId: 'u1', screeningPrompt: '', coverLetterPrompt: '', resumes: [] };
const renderAt = (url: string) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/accounts/:id" element={<AccountEdit />} /></Routes>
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

describe('Profile Prompts tab', () => {
  it('the profile tab no longer holds the prompts; the Prompts tab does', async () => {
    renderAt('/accounts/a1');
    expect(await screen.findByText('Resumes section')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Tailoring' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Prompts' }));
    expect(await screen.findByRole('heading', { name: 'Tailoring' })).toBeTruthy();
    expect(screen.getByText('1 tailoring unit(s)')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Shared prompts/ }).getAttribute('href')).toBe('/accounts/shared-prompts');
  });

  it('?tab=prompts opens it and Save sends the profile prompts through the existing API', async () => {
    renderAt('/accounts/a1?tab=prompts');
    expect((await screen.findByRole('tab', { name: 'Prompts' })).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /screening answers, cover letter/ }));
    fireEvent.change(screen.getByLabelText('Screening Q&A answering prompt'), { target: { value: 'Be brief' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalledWith('a1', expect.objectContaining({
      screeningPrompt: 'Be brief', defaultPromptId: 'u1', resumePrompts: [expect.objectContaining({ id: 'u1', name: 'Backend', body: 'Write well' })],
    })));
  });
});
