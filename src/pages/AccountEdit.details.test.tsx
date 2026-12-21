// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, type To } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { ApiError } from '../api/client';
import AccountEdit from './AccountEdit';

const api = vi.hoisted(() => ({ getAccount: vi.fn(), updateAccount: vi.fn(), getResumeLimits: vi.fn(), createAccount: vi.fn(), deleteAccount: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../components/ResumesSection', () => ({ default: () => <p>Resumes section</p> }));
vi.mock('../components/profiles/ProfileMetricsPanel', async () => {
  const { useSearchParams } = await import('react-router-dom');
  return { default: function Panel() {
    const [, set] = useSearchParams(); // as useUrlFilters writes the range: no navigation state
    return <button type="button" onClick={() => set({ range: 'last_month' }, { replace: true })}>Last month</button>;
  } };
});
vi.mock('../components/profiles/ExperienceEditor', () => ({ default: () => null }));
vi.mock('../components/profiles/StoriesEditor', () => ({ default: () => null }));
vi.mock('../components/promptEval/PromptEvalBlock', () => ({ default: () => null }));
vi.mock('../components/prompts/ResumeUnitsEditor', () => ({ default: () => null }));

const account = { _id: 'a1', name: 'Ana', showInGenerate: true, country: '', region: '', resumePrompts: [], defaultPromptId: null, screeningPrompt: '', coverLetterPrompt: '', resumes: [] };
const renderAt = (url: To | { pathname: string; search: string; state?: object }) => render(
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

const field = async (name: string | RegExp) => (await screen.findByLabelText(name)) as HTMLInputElement;
const set = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
const selected = async () => (await screen.findByRole('tab', { selected: true })).textContent;

describe('The profile tabs', () => {
  it.each([
    ['', 'Overview'], ['?tab=metrics', 'Overview'], ['?tab=nonsense', 'Overview'], ['?tab=prompts', 'Resumes and prompts'],
    ['?tab=resumes', 'Resumes and prompts'], ['?tab=profile', 'Details'], ['?tab=experience', 'Details'],
    ['?tab=stories', 'Details'], ['?tab=details', 'Details'],
  ])('"%s" opens %s', async (query, tab) => {
    renderAt(`/accounts/a1${query}`);
    expect(await selected()).toBe(tab);
  });
});

describe('Profile details', () => {
  it('nothing is sent until Save, then one request with only what changed', async () => {
    renderAt('/accounts/a1?tab=details');
    const name = await field('Profile name');
    set(name, ' Ana Backend ');
    fireEvent.blur(name);
    set(await field(/^Region/), 'US');
    expect(screen.getByText('Unsaved: Details')).toBeTruthy();
    expect(api.updateAccount).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(screen.queryByText(/^Unsaved/)).toBeNull());
    expect(api.updateAccount.mock.calls).toEqual([['a1', { name: 'Ana Backend', region: 'US' }]]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ana Backend');
    expect(name.value).toBe('Ana Backend');
  });

  it('Show in Generate is saved with the rest', async () => {
    renderAt('/accounts/a1?tab=details');
    fireEvent.click(await field('Show in Generate'));
    save();
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalledWith('a1', { showInGenerate: false }));
  });

  it('a saved name with stray spaces is not an unsaved change', async () => {
    api.getAccount.mockResolvedValue({ ...account, name: 'Ana ' });
    renderAt('/accounts/a1?tab=details');
    await field('Profile name');
    expect(screen.queryByText(/^Unsaved/)).toBeNull();
  });

  it('a profile without a name is not saved', async () => {
    renderAt('/accounts/a1?tab=details');
    set(await field('Profile name'), '  ');
    expect(screen.getAllByText('A profile needs a name.').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.updateAccount).not.toHaveBeenCalled();
  });

  it('what is typed while a save runs stays, still unsaved', async () => {
    let release = () => {};
    api.updateAccount.mockImplementation((_id: string, body: object) => new Promise((resolve) => {
      release = () => resolve({ ...account, ...body });
    }));
    renderAt('/accounts/a1?tab=details');
    const name = await field('Profile name');
    set(name, 'First');
    save();
    set(name, 'Second');
    release();
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('First'));
    expect(name.value).toBe('Second');
    expect(screen.getByText('Unsaved: Details')).toBeTruthy();
  });

  it('Delete asks, deletes, and goes to the list', async () => {
    api.deleteAccount.mockResolvedValue({ ok: true });
    renderAt('/accounts/a1?tab=details');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(api.deleteAccount).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText('Profiles list')).toBeTruthy();
    expect(api.deleteAccount).toHaveBeenCalledWith('a1');
  });
});

describe('Previous / Next through the profiles that need work', () => {
  const at = (state?: object) => renderAt({ pathname: '/accounts/a1', search: '?tab=details', state });
  const queue = ['a0', 'a1', 'a2'];
  beforeEach(() => api.getAccount.mockImplementation(async (id: string) => ({ ...account, _id: id, name: `Profile ${id}` })));

  it('says where you are, also after a tab change', async () => {
    at({ queue });
    expect(await screen.findByText('2 of 3 that need work')).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: 'Overview' }));
    expect(screen.getByText('2 of 3 that need work')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
    expect(screen.getByText('2 of 3 that need work')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Next' }));
    expect(await screen.findByText('3 of 3 that need work')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('link', { name: 'Next' }));
    expect(screen.getByText('3 of 3 that need work')).toBeTruthy();
  });

  it('the next profile shows its own saved name, not the last draft', async () => {
    at({ queue });
    await waitFor(async () => expect((await field('Profile name')).value).toBe('Profile a1'));
    set(await field('Profile name'), 'Draft');
    fireEvent.click(screen.getByRole('link', { name: 'Next' }));
    expect((await screen.findByRole('heading', { level: 1, name: 'Profile a2' }))).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect((await field('Profile name')).value).toBe('Profile a2');
    expect(screen.queryByText(/^Unsaved/)).toBeNull();
  });

  it.each([undefined, { queue: ['a1'] }, { queue: ['a5', 'a6'] }, { queue: 'a1' }])('is not shown for %j', async (state) => {
    at(state);
    await screen.findByRole('heading', { level: 1, name: 'Profile a1' });
    expect(screen.queryByText(/that need work/)).toBeNull();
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
    expect(await screen.findByRole('heading', { name: 'Ana' })).toBeTruthy();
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
