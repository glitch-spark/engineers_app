// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import type { ReactNode } from 'react';
import { AuthContext, type AuthState } from '../auth/AuthContext';

const api = vi.hoisted(() => ({ listResumeModels: vi.fn(), listJobAppliesResumeModels: vi.fn() }));
vi.mock('../api/endpoints', () => api);

import { useModelChoice } from './useModelChoice';

const opt = (id: string, over: object = {}) => ({
  id, label: id, provider: 'anthropic', tier: 'balanced', bestFor: '', estCostUsd: 0.05, isDefault: false, recommended: false, tag: '', ...over,
});
const LIST = { defaultId: 'opus', providers: [{ id: 'anthropic', label: 'Anthropic' }], models: [opt('haiku'), opt('sonnet'), opt('opus', { isDefault: true })] };

let userId = 'u1';
const wrapper = ({ children }: { children: ReactNode }) => (
  <AuthContext.Provider value={{ user: { id: userId } } as unknown as AuthState}>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  </AuthContext.Provider>
);
const keyFor = (task: string, id = 'u1') => `resume-model:v3:${id}:${task}`;

beforeEach(() => {
  userId = 'u1';
  localStorage.clear();
  api.listResumeModels.mockResolvedValue(LIST);
  api.listJobAppliesResumeModels.mockResolvedValue({ ...LIST, defaultId: 'haiku' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// The cover letter and the answers to application questions: a pick is the person's next default.
describe.each(['cover_letter', 'screening'] as const)('useModelChoice(%s) remembers the pick', (task) => {
  it('starts on the list default until something was picked', async () => {
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
    expect(localStorage.length).toBe(0);
  });

  it('a pick is still there on the next card, after a reload, and in another tab of the same browser', async () => {
    const first = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(first.result.current.value).toBe('opus'));
    act(() => first.result.current.setValue('haiku'));
    expect(first.result.current.value).toBe('haiku');
    expect(localStorage.getItem(keyFor(task))).toBe('haiku');
    first.unmount();
    const next = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(next.result.current.value).toBe('haiku'));
  });

  it('picking another provider is remembered too (it selects that provider\'s model)', async () => {
    api.listResumeModels.mockResolvedValue({
      ...LIST,
      providers: [{ id: 'anthropic', label: 'Anthropic' }, { id: 'openai', label: 'OpenAI' }],
      models: [...LIST.models, opt('gpt', { provider: 'openai', recommended: true })],
    });
    const first = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(first.result.current.value).toBe('opus'));
    act(() => first.result.current.setProvider('openai'));
    expect(first.result.current.value).toBe('gpt');
    first.unmount();
    const next = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(next.result.current.value).toBe('gpt'));
  });

  it('is kept per person: someone else on this browser starts on the default', async () => {
    localStorage.setItem(keyFor(task, 'u1'), 'haiku');
    userId = 'u2';
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
  });

  it('falls back to the default when the remembered model is no longer offered', async () => {
    localStorage.setItem(keyFor(task), 'retired-model');
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
  });

  it('ignores picks stored by older versions of the app', async () => {
    localStorage.setItem(`resume-model:u1:${task}`, 'haiku');
    localStorage.setItem(`resume-model:v2:u1:${task}`, 'haiku');
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
  });

  it('follows a pick made in another tab', async () => {
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
    act(() => {
      localStorage.setItem(keyFor(task), 'sonnet');
      window.dispatchEvent(new StorageEvent('storage', { key: keyFor(task), newValue: 'sonnet' }));
    });
    expect(result.current.value).toBe('sonnet');
  });

  it('still works for this visit when the browser will not store anything', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
    act(() => result.current.setValue('haiku'));
    expect(result.current.value).toBe('haiku');
  });
});

it('the cover letter and the answers are remembered separately', async () => {
  const letter = renderHook(() => useModelChoice('cover_letter'), { wrapper });
  await waitFor(() => expect(letter.result.current.value).toBe('opus'));
  act(() => letter.result.current.setValue('haiku'));
  letter.unmount();
  const answers = renderHook(() => useModelChoice('screening'), { wrapper });
  await waitFor(() => expect(answers.result.current.value).toBe('opus'));
});

it('works without a signed-in person too (the pick is kept under an anonymous name)', async () => {
  const bare = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>;
  const { result } = renderHook(() => useModelChoice('cover_letter'), { wrapper: bare });
  await waitFor(() => expect(result.current.value).toBe('opus'));
  act(() => result.current.setValue('haiku'));
  expect(localStorage.getItem(keyFor('cover_letter', 'anon'))).toBe('haiku');
});

// Everything else starts on the default on every visit (the system default, not the last pick).
describe.each([
  ['resume', undefined, 'opus'],
  ['judge', undefined, 'opus'],
  ['resume', 'job_applies', 'haiku'],
] as const)('useModelChoice(%s, %s)', (task, scope, byDefault) => {
  it('a pick lasts until the page is reloaded, then the default is back; nothing is stored', async () => {
    const first = renderHook(() => useModelChoice(task, scope), { wrapper });
    await waitFor(() => expect(first.result.current.value).toBe(byDefault));
    act(() => first.result.current.setValue('sonnet'));
    expect(first.result.current.value).toBe('sonnet');
    expect(localStorage.length).toBe(0);
    first.unmount();
    const again = renderHook(() => useModelChoice(task, scope), { wrapper });
    await waitFor(() => expect(again.result.current.value).toBe(byDefault));
  });

  it('ignores a pick an older version stored', async () => {
    localStorage.setItem(`resume-model:u1:${task}${scope ? `:${scope}` : ''}`, 'sonnet');
    const { result } = renderHook(() => useModelChoice(task, scope), { wrapper });
    await waitFor(() => expect(result.current.value).toBe(byDefault));
  });
});
