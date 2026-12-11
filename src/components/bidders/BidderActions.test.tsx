// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as Api from '../../api/endpoints';

vi.hoisted(() => {
  // The API client warns about an empty base URL at import; give it one so the output stays clean.
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

const api = vi.hoisted(() => ({
  newBidderInvite: vi.fn(), resetBidderLogin: vi.fn(), archiveBidder: vi.fn(), restoreBidder: vi.fn(), lookupAccounts: vi.fn(),
}));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'staff' } }) }));

import BidderActions from './BidderActions';

const invited: Api.Bidder = {
  _id: 'b1', name: 'Ana', country: null, profileId: 'p1', profileName: 'Dev-A', rate: 0.06, screenshotFolderUrl: '',
  folder: 'ana', status: 'invited', username: null, inviteExpiresAt: '2026-12-20T00:00:00Z', registeredAt: null,
  archivedAt: null, createdAt: '2026-01-01T00:00:00Z',
} as unknown as Api.Bidder;

const INVITE = { code: 'ABCD-1234', expiresAt: '2026-12-20T00:00:00Z' };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('BidderActions: the invite code', () => {
  let resolve: (v: typeof INVITE) => void = () => {};
  beforeEach(() => {
    api.newBidderInvite.mockImplementation(() => new Promise((r) => { resolve = r; }));
  });

  it('sends one request on a double click, says "Creating code…" while it runs, then shows the one code', async () => {
    const onChanged = vi.fn();
    render(<BidderActions bidder={invited} onChanged={onChanged} layout="page" />);
    const button = screen.getByRole('button', { name: 'Invite code' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(api.newBidderInvite).toHaveBeenCalledTimes(1);
    expect(api.newBidderInvite).toHaveBeenCalledWith('b1');
    const busy = await screen.findByRole('button', { name: /Creating code…/ });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(busy);
    expect(api.newBidderInvite).toHaveBeenCalledTimes(1);

    await act(async () => resolve(INVITE));
    expect(await screen.findByText('ABCD-1234')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invite code' }).getAttribute('aria-busy')).toBeNull());
  });
});

describe('BidderActions: confirms', () => {
  it('Archive asks in an in-app dialog and archives once, the dialog busy until it answers', async () => {
    let done: () => void = () => {};
    api.archiveBidder.mockImplementation(() => new Promise<void>((r) => { done = r; }));
    const onChanged = vi.fn();
    render(<BidderActions bidder={invited} onChanged={onChanged} layout="page" />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Ana' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Archive bidder?' });
    const confirm = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Archive')!;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.archiveBidder).toHaveBeenCalledTimes(1);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    await act(async () => done());
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });
});
