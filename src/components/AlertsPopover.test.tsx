// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  alertsUnreadCount: vi.fn(),
  listAlerts: vi.fn(),
  runAlertAction: vi.fn(),
  markAllAlertsRead: vi.fn(),
}));
vi.mock('../api/endpoints', () => api);

import AlertsPopover from './AlertsPopover';

const LONG_WORD = 'x'.repeat(94);
const renewal = {
  _id: 'n1',
  kind: 'card_renewal',
  title: 'Netflix',
  body: `Renews tomorrow. Note: ${LONG_WORD}`,
  unread: true,
  meta: { cardLast4: '4242' },
  actions: [
    { key: 'paid', label: 'Paid' },
    { key: 'go', label: 'Log' },
    { key: 'stop', label: 'Stop' },
  ],
};

function renderBell() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter>
        <AlertsPopover />
      </MemoryRouter>
    </SWRConfig>,
  );
}
const openInbox = async () => fireEvent.click(await screen.findByRole('button', { name: /^Alerts/ }));

beforeEach(() => {
  api.alertsUnreadCount.mockResolvedValue({ count: 1 });
  api.listAlerts.mockResolvedValue({ alerts: [renewal] });
  api.runAlertAction.mockResolvedValue(renewal);
  api.markAllAlertsRead.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Alerts inbox', () => {
  it('a failed load shows the error with Retry, not "caught up"', async () => {
    api.listAlerts.mockReset();
    api.listAlerts.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ alerts: [renewal] });
    renderBell();
    await openInbox();
    const inbox = await screen.findByRole('dialog', { name: 'Alerts' });
    expect(await within(inbox).findByText("Couldn't load alerts")).toBeTruthy();
    expect(within(inbox).queryByText(/caught up/i)).toBeNull();
    fireEvent.click(within(inbox).getByRole('button', { name: 'Retry' }));
    expect(await within(inbox).findByText('Netflix')).toBeTruthy();
  });

  it('a coin renewal shows a coin icon and the wallet tail, not card digits', async () => {
    const coin = {
      ...renewal,
      _id: 'n2',
      title: 'Hosting',
      body: 'Hosting is due in 2 days ($20.00), paid in coin. Log this month’s charge?',
      meta: { payMethod: 'coin', cardLast4: null, coinTail: 'ab12' },
    };
    api.listAlerts.mockResolvedValue({ alerts: [coin, renewal] });
    renderBell();
    await openInbox();
    const inbox = await screen.findByRole('dialog', { name: 'Alerts' });
    const [coinRow, cardRow] = await within(inbox).findAllByRole('listitem');
    expect(within(coinRow).getByText('…ab12')).toBeTruthy();
    expect(within(coinRow).queryByText(/\*{4}/)).toBeNull();
    expect(coinRow.querySelector('.lucide-coins')).not.toBeNull();
    expect(coinRow.querySelector('.lucide-credit-card')).toBeNull();
    // the card alert next to it is unchanged
    expect(within(cardRow).getByText('****4242')).toBeTruthy();
    expect(cardRow.querySelector('.lucide-credit-card')).not.toBeNull();
    // and a coin alert takes the same Paid / Log / Stop actions
    expect(within(coinRow).getAllByRole('button').map((b) => b.textContent)).toEqual(['Paid', 'Log', 'Stop']);
  });

  it('an empty inbox says so', async () => {
    api.listAlerts.mockResolvedValue({ alerts: [] });
    renderBell();
    await openInbox();
    expect(await screen.findByText(/caught up/i)).toBeTruthy();
  });

  it('long words in an alert wrap instead of being cut off', async () => {
    renderBell();
    await openInbox();
    const body = await screen.findByText(/Renews tomorrow/);
    expect(body.className).toMatch(/break-words|overflow-wrap/);
  });

  it('Skip month asks in the app dialog and sends one request on a double click', async () => {
    let release: () => void = () => {};
    api.runAlertAction.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ ...renewal, actions: [], resolution: 'paid' });
    }));
    renderBell();
    await openInbox();
    fireEvent.click(await screen.findByRole('button', { name: 'Paid this month — skip reminder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Skip this month?' });
    const confirm = within(dialog).getByRole('button', { name: 'Skip month' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.runAlertAction).toHaveBeenCalledTimes(1);
    expect(api.runAlertAction).toHaveBeenCalledWith('n1', 'paid');
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    release();
    await waitFor(() => expect(api.alertsUnreadCount).toHaveBeenCalledTimes(2));
  });

  it('Mark all read sends one request on a double click', async () => {
    let release: () => void = () => {};
    api.markAllAlertsRead.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ ok: true });
    }));
    renderBell();
    await openInbox();
    const markAll = await screen.findByRole('button', { name: 'Mark all read' });
    fireEvent.click(markAll);
    fireEvent.click(markAll);
    expect(api.markAllAlertsRead).toHaveBeenCalledTimes(1);
    expect(markAll.getAttribute('aria-busy')).toBe('true');
    release();
    await waitFor(() => expect(markAll.hasAttribute('aria-busy')).toBe(false));
  });
});
