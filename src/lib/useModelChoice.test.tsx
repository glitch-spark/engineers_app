// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import type { ReactNode } from 'react';

const api = vi.hoisted(() => ({ listResumeModels: vi.fn(), listJobAppliesResumeModels: vi.fn() }));
vi.mock('../api/endpoints', () => api);

import { useModelChoice } from './useModelChoice';

const opt = (id: string, over: object = {}) => ({
  id, label: id, provider: 'anthropic', tier: 'balanced', bestFor: '', estCostUsd: 0.05, isDefault: false, recommended: false, tag: '', ...over,
});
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

describe.each([
  ['resume', undefined, 'opus'],
  ['cover_letter', undefined, 'opus'],
  ['screening', undefined, 'opus'],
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
