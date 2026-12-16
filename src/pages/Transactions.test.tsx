// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  listTransactions: vi.fn(),
  lookupUsers: vi.fn(),
  transactionCardHints: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
}));
vi.mock('../api/endpoints', () => api);
vi.mock('../components/dashboard/NetIncomeCard', () => ({ default: () => null }));
const auth = vi.hoisted(() => ({ user: { id: 'adm', role: 'admin', name: 'Admin' } }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));

import TransactionsPage from './Transactions';

const tx = (extra: Record<string, unknown> = {}) => ({
  _id: 't1',
  date: '2026-12-11T00:00:00Z',
  amount: 25,
  description: 'Proxy pool',
  status: 'pending',
  userId: { _id: 'u2', name: 'Sam Staff' },
  payerId: { _id: 'u2', name: 'Sam Staff' },
  payMethod: 'card',
  cardLast4: '4242',
  billingCycle: 'monthly',
  ...extra,
});
const listOf = (transactions: unknown[]) => ({
  transactions,
  pagination: { page: 1, limit: 20, total: transactions.length, totalPages: 1, hasPrev: false, hasNext: false },
  totals: { count: transactions.length, net: 25, income: 25, outcome: 0 },
});

function renderPage(url = '/transactions') {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={[url]}>
        <TransactionsPage />
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  auth.user = { id: 'adm', role: 'admin', name: 'Admin' };
  api.listTransactions.mockResolvedValue(listOf([tx()]));
  api.lookupUsers.mockResolvedValue({ users: [{ _id: 'adm', name: 'Admin' }, { _id: 'u2', name: 'Sam Staff' }] });
  api.transactionCardHints.mockResolvedValue({ cards: [] });
  api.createTransaction.mockResolvedValue({});
  api.updateTransaction.mockResolvedValue({});
  api.deleteTransaction.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Transactions list', () => {
  it('a failed load shows the error with Retry, not "No transactions"', async () => {
    api.listTransactions.mockReset();
    api.listTransactions
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(listOf([tx()]));
    renderPage();
    expect(await screen.findByText("Couldn't load transactions")).toBeTruthy();
    expect(screen.queryByText(/No transactions/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Proxy pool')).toBeTruthy();
  });

  it('shows the day as a calendar date and the status as a badge', async () => {
    renderPage();
    const row = (await screen.findByText('Proxy pool')).closest('tr')!;
    expect(within(row).getByText('Dec 11, 2026')).toBeTruthy();
    expect(within(row).getByText('Pending').className).toContain('badge-warning');
  });
});

describe('Transaction notes', () => {
  it('shows the notes under the description, also on a locked row', async () => {
    auth.user = { id: 'u3', role: 'user', name: 'Other' };
    api.listTransactions.mockResolvedValue(listOf([tx({ status: 'approved', notes: 'Renews on the 5th' })]));
    renderPage();
    const note = await screen.findByText('Renews on the 5th');
    expect(note.closest('td')!.textContent).toContain('Proxy pool');
  });
});

describe('Transactions row actions', () => {
  it('Approve sends one request on a double click and blocks Reject meanwhile', async () => {
    let release: () => void = () => {};
    api.updateTransaction.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({});
    }));
    renderPage();
    const approve = await screen.findByRole('button', { name: /^Approve transaction/ });
    fireEvent.click(approve);
    fireEvent.click(approve);
    expect(api.updateTransaction).toHaveBeenCalledTimes(1);
    expect(api.updateTransaction).toHaveBeenCalledWith('t1', { status: 'approved' });
    expect(approve.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', { name: /^Reject transaction/ }) as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect(api.listTransactions).toHaveBeenCalledTimes(2));
  });

  it('Delete asks in a dialog (not window.confirm) and deletes once', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    let release: () => void = () => {};
    api.deleteTransaction.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ ok: true });
    }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Delete transaction/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete transaction?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete transaction' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.deleteTransaction).toHaveBeenCalledTimes(1);
    expect(api.deleteTransaction).toHaveBeenCalledWith('t1');
    expect(confirmSpy).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(api.listTransactions).toHaveBeenCalledTimes(2));
    confirmSpy.mockRestore();
  });
});

describe('Opened from a renewal alert', () => {
  const WALLET = '0xAbC1234567890def00000000000000000000ab12';

  it('a coin renewal opens the form as a monthly coin payment with the wallet filled in', async () => {
    const query = new URLSearchParams({
      renew: '1', method: 'coin', address: WALLET, description: 'Hosting', amount: '20', cycle: 'monthly',
    });
    renderPage(`/transactions?${query}`);
    const dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    expect((within(dialog).getByLabelText(/^Pay method/) as HTMLSelectElement).value).toBe('coin');
    expect((within(dialog).getByLabelText('Wallet address') as HTMLInputElement).value).toBe(WALLET);
    expect((within(dialog).getByLabelText(/^Amount/) as HTMLInputElement).value).toBe('20');
    expect((within(dialog).getByLabelText('Description') as HTMLInputElement).value).toBe('Hosting');
    expect((within(dialog).getByLabelText('Billing') as HTMLSelectElement).value).toBe('monthly');
    expect(within(dialog).queryByLabelText(/^Last 4 digits of card/)).toBeNull();
  });

  it('a card renewal still opens the form as a card payment', async () => {
    const query = new URLSearchParams({
      renew: '1', last4: '6400', description: 'Cursor Pro', amount: '20', cycle: 'monthly', label: 'Work',
    });
    renderPage(`/transactions?${query}`);
    const dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    expect((within(dialog).getByLabelText(/^Pay method/) as HTMLSelectElement).value).toBe('card');
    expect((within(dialog).getByLabelText(/^Last 4 digits of card/) as HTMLInputElement).value).toBe('6400');
    expect((within(dialog).getByLabelText('Card nickname') as HTMLInputElement).value).toBe('Work');
    expect(within(dialog).queryByLabelText('Wallet address')).toBeNull();
  });
});

describe('New transaction dialog', () => {
  it('the amount keeps a leading minus while typing and saves an expense', async () => {
    renderPage();
    await screen.findByText('Proxy pool');
    fireEvent.click(screen.getByRole('button', { name: 'New transaction' }));
    const dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    const amount = within(dialog).getByLabelText(/^Amount/) as HTMLInputElement;
    expect(amount.value).toBe('');
    fireEvent.change(amount, { target: { value: '-' } });
    expect(amount.value).not.toBe('0');
    fireEvent.change(amount, { target: { value: '-12.5' } });
    fireEvent.change(within(dialog).getByLabelText(/^Pay method/), { target: { value: 'coin' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create transaction' }));
    await waitFor(() => expect(api.createTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: -12.5, payMethod: 'coin' })));
  });

  it('a missing amount is shown under the field, and nothing is sent', async () => {
    renderPage();
    await screen.findByText('Proxy pool');
    fireEvent.click(screen.getByRole('button', { name: 'New transaction' }));
    const dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create transaction' }));
    const amount = within(dialog).getByLabelText(/^Amount/);
    await waitFor(() => expect(amount.getAttribute('aria-invalid')).toBe('true'));
    expect(document.activeElement).toBe(amount);
    expect(api.createTransaction).not.toHaveBeenCalled();
  });

  it('asks before discarding typed work on Escape; a clean dialog closes at once', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'New transaction' }));
    let dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: '12' } });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: 'Discard unsaved changes?' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'New transaction' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New transaction' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'New transaction' }));
    dialog = await screen.findByRole('dialog', { name: 'New transaction' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New transaction' })).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull();
  });
});
