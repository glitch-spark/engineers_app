// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import type { ReactNode } from 'react';

const api = vi.hoisted(() => ({ listResumeModels: vi.fn(), listJobAppliesResumeModels: vi.fn() }));
vi.mock('../api/endpoints', () => api);
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { useModelChoice } from './useModelChoice';

const opt = (id: string, over: object = {}) => ({
  id, label: id, provider: 'anthropic', tier: 'balanced', bestFor: '', estCostUsd: 0.05, isDefault: false, recommended: false, tag: '', ...over,
});
// The list's default is the person's own (Account settings > Model settings) when they saved one.
const LIST = { defaultId: 'opus', providers: [{ id: 'anthropic', label: 'Anthropic' }], models: [opt('haiku'), opt('sonnet'), opt('opus', { isDefault: true })] };

const wrapper = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);

beforeEach(() => {
  localStorage.clear();
  api.listResumeModels.mockResolvedValue(LIST);
  api.listJobAppliesResumeModels.mockResolvedValue({ ...LIST, defaultId: 'haiku' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each(['resume', 'cover_letter', 'screening'] as const)('useModelChoice(%s)', (task) => {
  it('starts on the list default, which is the account default', async () => {
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
  });

  it('keeps a pick for this visit only: nothing is stored, and a remembered pick is not read', async () => {
    localStorage.setItem(`resume-model:u1:${task}`, 'haiku');
    localStorage.setItem(`resume-model:v2:u1:${task}`, 'haiku');
    const { result } = renderHook(() => useModelChoice(task), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
    act(() => result.current.setValue('sonnet'));
    expect(result.current.value).toBe('sonnet');
    expect(localStorage.getItem(`resume-model:u1:${task}`)).toBe('haiku'); // untouched
  });
});

describe('useModelChoice where there is no account default', () => {
  it('judge: remembers the pick', async () => {
    const { result, unmount } = renderHook(() => useModelChoice('judge'), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('opus'));
    act(() => result.current.setValue('sonnet'));
    expect(localStorage.getItem('resume-model:u1:judge')).toBe('sonnet');
    unmount();
    const again = renderHook(() => useModelChoice('judge'), { wrapper });
    await waitFor(() => expect(again.result.current.value).toBe('sonnet'));
  });

  it('Job Applies resume list: remembers the pick, apart from the Resume page', async () => {
    const { result } = renderHook(() => useModelChoice('resume', 'job_applies'), { wrapper });
    await waitFor(() => expect(result.current.value).toBe('haiku'));
    act(() => result.current.setValue('sonnet'));
    expect(localStorage.getItem('resume-model:u1:resume:job_applies')).toBe('sonnet');
    expect(localStorage.getItem('resume-model:u1:resume')).toBeNull();
  });
});
