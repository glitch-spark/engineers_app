// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiUsageCard from './AiUsageCard';

const getAiUsage = vi.hoisted(() => vi.fn((_p: unknown): Promise<unknown> => new Promise(() => {})));
vi.mock('../../api/endpoints', async (orig) => ({
  ...(await orig<object>()),
  getAiUsage: (p: unknown) => getAiUsage(p),
}));
vi.mock('../../theme/ThemeProvider', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'admin', id: 'me' } }) }));
vi.mock('../../lib/useFirstTeamMember', async (orig) => ({ ...(await orig<object>()), useTeamLookup: () => ({ data: { users: [] } }) }));

afterEach(cleanup);
beforeEach(() => {
  getAiUsage.mockReset().mockImplementation(() => new Promise(() => {}));
});

const show = (url = '/') => render(
  <SWRConfig value={{ provider: () => new Map() }}>
    <MemoryRouter initialEntries={[url]}><AiUsageCard /></MemoryRouter>
  </SWRConfig>,
);

const base = { inputTokens: 1, outputTokens: 1, estimated: false };
const ROWS = [
  { ...base, userId: 'p', userName: 'Priya', feature: 'resume', model: 'claude-sonnet-5-5', provider: 'anthropic', calls: 3, costUsd: 0.3 },
  { ...base, userId: 'p', userName: 'Priya', feature: 'cover_letter', model: 'gpt-4o-mini', provider: 'openai', calls: 2, costUsd: 0.1 },
  { ...base, userId: 'a', userName: 'Alex', feature: 'screening', model: 'gpt-4o-mini', provider: 'openai', calls: 1, costUsd: 0.05 },
];
const REPORT = {
  from: '', to: '', tz: 'UTC', bucket: 'day',
  totals: { costUsd: 0.45, calls: 6, inputTokens: 3, outputTokens: 3, estimatedCostUsd: 0, unpricedCalls: 0 },
  series: [],
  rows: ROWS,
  options: { users: [], features: [], models: [], providers: ['anthropic', 'openai'] },
};
const rowOf = (name: RegExp) => screen.getByRole('button', { name }).closest('tr')!;

describe('AiUsageCard filters', () => {
  it('sends the providers chosen in the URL', async () => {
    show('/?providers=openai');
    await waitFor(() => expect(getAiUsage).toHaveBeenCalled());
    expect((getAiUsage.mock.calls.at(-1)![0] as { provider: string[] }).provider).toEqual(['openai']);
  });

  it('renders its own filter bar with the breakdown filters', () => {
    show();
    for (const label of ['Users', 'Features', 'Models', 'Providers']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByLabelText('Filters')).toBeTruthy();
  });
});

describe('AiUsageCard breakdown', () => {
  beforeEach(() => getAiUsage.mockResolvedValue(REPORT));

  it('one row per user with Claude and OpenAI split', async () => {
    show();
    await screen.findByRole('button', { name: /Priya/ });
    const cells = within(rowOf(/Priya/)).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(expect.arrayContaining(['$0.30', '$0.10', '$0.40']));
    expect(screen.getByRole('button', { name: /Alex/ })).toBeTruthy();
  });

  it('expanding a user shows its features', async () => {
    show();
    const priya = await screen.findByRole('button', { name: /Priya/ });
    expect(screen.queryByText('Cover letter')).toBeNull();
    fireEvent.click(priya);
    expect(priya.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Resume')).toBeTruthy();
    expect(screen.getByText('Cover letter')).toBeTruthy();
  });

  it('group by provider hides the pivot columns', async () => {
    show();
    await screen.findByRole('columnheader', { name: 'Claude' });
    fireEvent.click(screen.getByRole('radio', { name: 'Provider' }));
    expect(screen.queryByRole('columnheader', { name: 'Claude' })).toBeNull();
    expect(screen.getByRole('button', { name: /Claude/, expanded: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: /OpenAI/, expanded: false })).toBeTruthy();
  });

  it('changing group-by collapses the open row', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Priya/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Feature' }));
    fireEvent.click(screen.getByRole('radio', { name: 'User' }));
    expect(screen.getByRole('button', { name: /Priya/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('provider tile toggles the filter', async () => {
    show();
    const tile = await screen.findByRole('button', { name: /OpenAI/, pressed: false });
    fireEvent.click(tile);
    await waitFor(() =>
      expect((getAiUsage.mock.calls.at(-1)![0] as { provider: string[] }).provider).toEqual(['openai']));
  });

  it('provider filter on dims the other tile and hides the pivot', async () => {
    getAiUsage.mockResolvedValue({ ...REPORT, rows: ROWS.filter((r) => r.provider === 'openai') });
    show('/?providers=openai');
    const claude = await screen.findByRole('button', { name: /Claude/, pressed: false });
    expect(claude.className).toContain('opacity-50');
    expect(claude.textContent).toContain('—');
    expect(screen.queryByRole('columnheader', { name: 'Claude' })).toBeNull();
  });

  it('a provider with no calls and no filter says so, not "Filtered out"', async () => {
    getAiUsage.mockResolvedValue({ ...REPORT, rows: ROWS.filter((r) => r.provider === 'openai') });
    show();
    const claude = await screen.findByRole('button', { name: /Claude/, pressed: false });
    expect(claude.textContent).toContain('No calls');
    expect(claude.textContent).not.toContain('Filtered out');
    expect(claude.className).not.toContain('opacity-50');
  });

  it('keeps the table while a filter change loads: no skeleton, a busy region and a spinner in the bar', async () => {
    show();
    const tile = await screen.findByRole('button', { name: /OpenAI/, pressed: false });
    getAiUsage.mockImplementation(() => new Promise((r) => setTimeout(() => r(REPORT), 400))); // the filtered report is slow
    fireEvent.click(tile);
    await waitFor(() => expect(getAiUsage).toHaveBeenCalledTimes(2));
    const priya = screen.getByRole('button', { name: /Priya/ });
    expect(priya.closest('[aria-busy="true"]')).toBeTruthy();
    expect(document.querySelector('.skeleton')).toBeNull();
    const spinner = screen.getByText('Loading AI usage…').closest('[role="status"]')!;
    expect(screen.getByLabelText('Filters').contains(spinner)).toBe(true);
    // Let the slow report land, so no request is left pending when the test ends.
    await waitFor(() => expect(screen.queryByText('Loading AI usage…')).toBeNull());
  });

  it('a failed load shows ErrorState with Retry, not the empty text', async () => {
    getAiUsage.mockRejectedValueOnce(new Error('The usage service is down'));
    show();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load AI usage");
    expect(screen.queryByText('No AI calls in this period.')).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /Priya/ })).toBeTruthy();
  });

  it('empty rows show the empty message', async () => {
    getAiUsage.mockResolvedValue({ ...REPORT, rows: [], totals: { ...REPORT.totals, costUsd: 0, calls: 0 } });
    show();
    expect(await screen.findByText('No AI calls in this period.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
