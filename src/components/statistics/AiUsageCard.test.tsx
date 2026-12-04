// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AiUsageCard from './AiUsageCard';

const getAiUsage = vi.hoisted(() => vi.fn((_p: unknown): Promise<unknown> => new Promise(() => {})));
vi.mock('../../api/endpoints', async (orig) => ({
  ...(await orig<object>()),
  getAiUsage: (p: unknown) => getAiUsage(p),
}));
vi.mock('../../theme/ThemeProvider', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'admin', id: 'me' } }) }));
vi.mock('../../lib/useFirstTeamMember', async (orig) => ({ ...(await orig<object>()), useTeamLookup: () => ({ data: { users: [] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = (embedded: boolean, url = '/') => render(
  <SWRConfig value={{ provider: () => new Map() }}>
    <MemoryRouter initialEntries={[url]}><AiUsageCard embedded={embedded} /></MemoryRouter>
  </SWRConfig>,
);

const REPORT = {
  from: '', to: '', tz: 'UTC', bucket: 'day',
  totals: { costUsd: 0.35, calls: 2, inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0, unpricedCalls: 0 },
  series: [{ bucket: '2026-12-04', costUsd: 0.35, calls: 2, byFeature: {}, byModel: {}, byUser: {},
    byProvider: { openai: 0.3, anthropic: 0.05 } }],
  rows: [],
  options: { users: [], features: [], models: [], providers: ['anthropic', 'openai'] },
};

describe('AiUsageCard providers', () => {
  it('sends the providers chosen in the URL', async () => {
    show(true, '/?providers=openai');
    expect(screen.getByText('Providers')).toBeTruthy();
    await waitFor(() => expect(getAiUsage).toHaveBeenCalled());
    expect((getAiUsage.mock.calls.at(-1)![0] as { provider: string[] }).provider).toEqual(['openai']);
  });

  it('splits the chart by provider', async () => {
    // Recharts' ResponsiveContainer needs it; jsdom has none.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    getAiUsage.mockResolvedValue(REPORT);
    show(true);
    expect(await screen.findByRole('radio', { name: 'Provider' })).toBeTruthy();
  });
});

describe('AiUsageCard embedded', () => {
  it('renders the breakdown filters without a second filter bar', () => {
    show(true);
    expect(screen.getByText('Users')).toBeTruthy();
    expect(screen.getByText('Features')).toBeTruthy();
    expect(screen.getByText('Models')).toBeTruthy();
    expect(screen.getByText('Providers')).toBeTruthy();
    expect(screen.queryByLabelText('Filters')).toBeNull();
  });

  it('standalone keeps its own bar', () => {
    show(false);
    expect(screen.getByText('Users')).toBeTruthy();
    expect(screen.getByLabelText('Filters')).toBeTruthy();
  });

  it('survives an older API without byProvider', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const { byProvider: _drop, ...point } = REPORT.series[0];
    getAiUsage.mockResolvedValue({ ...REPORT, series: [point], options: { users: [], features: [], models: [] } });
    show(true);
    fireEvent.click(await screen.findByRole('radio', { name: 'Provider' }));
    expect(screen.getByRole('radio', { name: 'Provider' }).getAttribute('aria-checked')).toBe('true');
  });
});
