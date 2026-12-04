import { describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn(() => Promise.resolve({}));
vi.mock('./client', async (orig) => ({ ...(await orig<object>()), apiFetch: (...a: unknown[]) => apiFetch(...(a as [])) }));

describe('getAiUsage', () => {
  it('repeats provider like the other list filters', async () => {
    const { getAiUsage } = await import('./endpoints');
    await getAiUsage({ from: 'a', to: 'b', tz: 'UTC', provider: ['openai', 'anthropic'] });
    const url = (apiFetch.mock.calls[0] as unknown as [string])[0];
    expect(new URLSearchParams(url.split('?')[1]).getAll('provider')).toEqual(['openai', 'anthropic']);
  });
});
