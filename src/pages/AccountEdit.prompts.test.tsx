// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import AccountEdit from './AccountEdit';

const api = vi.hoisted(() => ({ getAccount: vi.fn(), updateAccount: vi.fn(), getResumeLimits: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../components/ResumesSection', () => ({ default: () => <p>Resumes section</p> }));
vi.mock('../components/profiles/ProfileMetricsPanel', () => ({ default: () => <Link to="/accounts/a1?tab=resumes&unit=u2">Fix unit</Link> }));
vi.mock('../components/profiles/ExperienceEditor', () => ({ default: () => null }));
vi.mock('../components/profiles/StoriesEditor', () => ({ default: () => null }));
vi.mock('../components/promptEval/PromptEvalBlock', () => ({ default: () => null }));
vi.mock('../components/prompts/TemplatePane', () => ({ default: () => null }));

const account = { _id: 'a1', name: 'Ana', resumePrompts: [{ id: 'u1', name: 'Backend', roles: ['backend'], body: 'Write well', templateHtml: '<p/>' }, { id: 'u2', name: 'Platform', roles: ['devops'], body: 'Short', templateHtml: '<p/>' }], defaultPromptId: 'u1', screeningPrompt: '', coverLetterPrompt: '', resumes: [] };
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

const unitName = async () => ((await screen.findByLabelText('Name')) as HTMLInputElement).value;

describe('Resumes and prompts', () => {
  it('holds the tailoring units, the fixed resumes and the shared prompts link', async () => {
    renderAt('/accounts/a1?tab=resumes');
    expect(await screen.findByRole('heading', { name: 'Tailoring' })).toBeTruthy();
    expect(screen.getByText('Resumes section')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Shared prompts/ }).getAttribute('href')).toBe('/accounts/shared-prompts');
    expect(await unitName()).toBe('Backend');
  });

  it.each([['u2', 'Platform'], ['gone', 'Backend']])('&unit=%s opens the %s unit', async (unit, name) => {
    renderAt(`/accounts/a1?tab=resumes&unit=${unit}`);
    expect(await unitName()).toBe(name);
  });

  it('a link on Overview opens its unit in the mounted editor, again after another one was picked, and hands over the focus', async () => {
    renderAt('/accounts/a1');
    const fix = async () => { const link = await screen.findByRole('link', { name: 'Fix unit' }); link.focus(); fireEvent.click(link); };
    await fix();
    expect(await unitName()).toBe('Platform');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Resumes and prompts' })));
    fireEvent.click(screen.getByRole('tab', { name: /^Backend/ }));
    expect(await unitName()).toBe('Backend');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await fix();
    expect(await unitName()).toBe('Platform');
  });

  it('Save sends all the prompts through the existing API; edits survive a tab change', async () => {
    renderAt('/accounts/a1?tab=resumes');
    fireEvent.click(await screen.findByRole('button', { name: /screening answers, cover letter/ }));
    fireEvent.change(screen.getByLabelText('Screening Q&A answering prompt'), { target: { value: 'Be brief' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(screen.getByText('Unsaved: Prompts')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByText(/^Unsaved/)).toBeNull());
    expect(api.updateAccount.mock.calls).toEqual([['a1', {
      resumePrompts: [
        { id: 'u1', name: 'Backend', roles: ['backend'], body: 'Write well', templateHtml: '<p/>', templateName: '' },
        { id: 'u2', name: 'Platform', roles: ['devops'], body: 'Short', templateHtml: '<p/>', templateName: '' },
      ],
      defaultPromptId: 'u1', screeningPrompt: 'Be brief', coverLetterPrompt: '',
    }]]);
  });

  it('a unit without a name blocks saving and says so', async () => {
    renderAt('/accounts/a1?tab=resumes');
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: '' } });
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Fix the unit names first.')).toBeTruthy();
    expect(api.updateAccount).not.toHaveBeenCalled();
  });
});
