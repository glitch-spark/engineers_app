// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CallerPayoutDialog, { CallerPayoutButton } from './CallerPayoutDialog';

const m = vi.hoisted(() => ({
  getCallerPayouts: vi.fn(), listCallers: vi.fn(), downloadCallerPayout: vi.fn(), error: vi.fn(),
}));
vi.mock('../../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../../api/endpoints')>('../../api/endpoints')),
  getCallerPayouts: m.getCallerPayouts, listCallers: m.listCallers,
}));
vi.mock('../../lib/callerPayoutPdf', () => ({ downloadCallerPayout: m.downloadCallerPayout }));
vi.mock('../../lib/notify', () => ({ notify: { success: vi.fn(), error: m.error } }));

const omar = { callerId: 'c1', name: 'Omar', done: 3, passed: 1, rejected: 1, awaiting: 1, passRate: 0.5, rounds: [] };
const lee = { ...omar, callerId: 'c2', name: 'Lee', done: 2, passed: 2, rejected: 0, awaiting: 0, passRate: 1 };
const report = (callers: unknown[]) => ({ start: '2026-11-01', end: '2026-11-30', callers });
const PERIOD = { from: '2026-11-01', to: '2026-11-30' };
const NOV = { start: '2026-11-01', end: '2026-11-30' };

const renderIt = (callerId = 'c1') => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <CallerPayoutDialog open period={PERIOD} callerId={callerId} onClose={vi.fn()} />
  </SWRConfig>,
);
const ready = () => screen.findByRole('combobox', { name: 'Caller' });
const exportPdf = (name = 'Omar') => fireEvent.click(screen.getByRole('button', { name: `Export PDF for ${name}` }));

beforeEach(() => {
  m.getCallerPayouts.mockResolvedValue(report([omar, lee]));
  m.downloadCallerPayout.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CallerPayoutDialog', () => {
  it("shows the chosen caller's results for the page's period, ", async () => {
    renderIt();
    await ready();
    expect(m.getCallerPayouts).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
    const summary = screen.getByRole('list', { name: 'Results' });
    expect(within(summary).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Done3', 'Passed1', 'Rejected1', 'Awaiting1', 'Pass rate50%',
    ]);
  });

  it('opens on the first caller when the page has no Caller filter, or one with no results', async () => {
    renderIt('');
    expect(((await ready()) as HTMLSelectElement).value).toBe('c1');
    cleanup();
    renderIt('zz');
    expect(((await ready()) as HTMLSelectElement).value).toBe('c1');
  });

  it("exports the chosen caller's PDF for the period, with no payment field", async () => {
    renderIt();
    await ready();
    expect(screen.queryByRole('textbox')).toBeNull();
    exportPdf();
    await waitFor(() => expect(m.downloadCallerPayout).toHaveBeenCalledWith(omar, NOV));
  });

  it('exports the caller picked in the dropdown', async () => {
    renderIt();
    await ready();
    fireEvent.change(screen.getByRole('combobox', { name: 'Caller' }), { target: { value: 'c2' } });
    exportPdf('Lee');
    await waitFor(() => expect(m.downloadCallerPayout).toHaveBeenCalledWith(lee, NOV));
  });

  it('reports a failed export', async () => {
    m.downloadCallerPayout.mockRejectedValue(new Error('boom'));
    renderIt();
    await ready();
    exportPdf();
    await waitFor(() => expect(m.error).toHaveBeenCalled());
  });

  it('says so when nobody had interviews', async () => {
    m.getCallerPayouts.mockResolvedValue(report([]));
    renderIt();
    expect(await screen.findByText('No caller interviews with a result in this period.')).toBeTruthy();
  });
});

describe('CallerPayoutButton', () => {
  const filters = { range: 'custom', from: '2026-11-01', to: '2026-11-30', caller: 'c2' } as const;
  const renderButton = (f: Record<string, string> = filters) => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <CallerPayoutButton filters={f as never} />
    </SWRConfig>,
  );

  it('shows managers a button that opens the dialog on the page\'s period and Caller filter', async () => {
    m.listCallers.mockResolvedValue({ callers: [], canManage: true });
    renderButton();
    fireEvent.click(await screen.findByRole('button', { name: 'Export PDF' }));
    expect(((await screen.findByRole('combobox', { name: 'Caller' })) as HTMLSelectElement).value).toBe('c2');
    expect(m.getCallerPayouts).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
  });

  it('is disabled while the date range is not valid', async () => {
    m.listCallers.mockResolvedValue({ callers: [], canManage: true });
    renderButton({ ...filters, to: '' });
    expect(((await screen.findByRole('button', { name: 'Export PDF' })) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is not shown to people who cannot manage callers', async () => {
    m.listCallers.mockResolvedValue({ callers: [], canManage: false });
    renderButton();
    await waitFor(() => expect(m.listCallers).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Export PDF' })).toBeNull();
  });
});
