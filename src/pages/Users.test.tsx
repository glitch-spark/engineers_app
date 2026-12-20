// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  listUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
  approveUser: vi.fn(),
}));
vi.mock('../api/endpoints', () => api);
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'admin' } }) }));

import { ApiError } from '../api/client';
import UsersPage from './Users';

const person = (n: number, extra: Record<string, unknown> = {}) => ({
  _id: `u${n}`,
  name: `Person ${n}`,
  email: `person${n}@example.com`,
  role: 'staff',
  isActive: true,
  createdAt: '2026-12-11T15:00:00Z',
  ...extra,
});
const pageOf = (page: number, total = 45) => ({
  page, limit: 20, total, totalPages: Math.ceil(total / 20), hasPrev: page > 1, hasNext: page * 20 < total,
});

function renderPage() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={['/users']}>
        <UsersPage />
      </MemoryRouter>
    </SWRConfig>,
  );
}

beforeEach(() => {
  api.listUsers.mockResolvedValue({ users: [person(1)], pagination: pageOf(1, 1) });
  api.createUser.mockResolvedValue({});
  api.updateUser.mockResolvedValue({});
  api.deleteUser.mockResolvedValue({ ok: true });
  api.approveUser.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Users list', () => {
  it('a failed load shows the error with Retry, not "No users"', async () => {
    api.listUsers.mockReset();
    api.listUsers
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ users: [person(1)], pagination: pageOf(1, 1) });
    renderPage();
    expect(await screen.findByText("Couldn't load users")).toBeTruthy();
    expect(screen.queryByText(/No users/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Person 1')).toBeTruthy();
  });

  it('keeps the rows and the pager while the next page loads', async () => {
    let releasePage2: () => void = () => {};
    api.listUsers.mockImplementation((p: { page: number }) => (p.page === 1
      ? Promise.resolve({ users: [person(1), person(2)], pagination: pageOf(1) })
      : new Promise((resolve) => {
        releasePage2 = () => resolve({ users: [person(21)], pagination: pageOf(2) });
      })));
    renderPage();
    expect(await screen.findByText('Person 1')).toBeTruthy();
    const pager = screen.getByRole('navigation', { name: 'Users pagination' });
    fireEvent.click(within(pager).getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(api.listUsers).toHaveBeenCalledWith(expect.objectContaining({ page: 2 })));

    expect(screen.getByText('Person 1')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Users' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Users pagination' })).toBe(pager);
    expect(pager.getAttribute('aria-busy')).toBe('true');

    releasePage2();
    expect(await screen.findByText('Person 21')).toBeTruthy();
    expect(screen.queryByText('Person 1')).toBeNull();
    expect(pager.hasAttribute('aria-busy')).toBe(false);
  });

  it('after a failed page, clicking that page again retries it', async () => {
    let failing = true;
    api.listUsers.mockImplementation(async (p: { page: number }) => {
      if (p.page === 2 && failing) throw new TypeError('Failed to fetch');
      return p.page === 1
        ? { users: [person(1)], pagination: pageOf(1) }
        : { users: [person(21)], pagination: pageOf(2) };
    });
    renderPage();
    expect(await screen.findByText('Person 1')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Users pagination' })).getByRole('button', { name: 'Page 2' }));
    expect(await screen.findByText("Couldn't load users")).toBeTruthy();
    const calls = api.listUsers.mock.calls.length;
    failing = false;
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Users pagination' })).getByRole('button', { name: 'Page 2' }));
    expect(await screen.findByText('Person 21')).toBeTruthy();
    expect(api.listUsers.mock.calls.length).toBeGreaterThan(calls);
  });

  it('shows the created day with the shared date format', async () => {
    renderPage();
    const row = (await screen.findByText('Person 1')).closest('tr')!;
    expect(within(row).getByText('Dec 11, 2026')).toBeTruthy();
  });
});

describe('Users row actions', () => {
  it('Approve asks in a dialog and sends one request on a double click', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    api.listUsers.mockResolvedValue({ users: [person(1, { isActive: false })], pagination: pageOf(1, 1) });
    let release: () => void = () => {};
    api.approveUser.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({});
    }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Approve Person 1/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve Person 1?' });
    const confirm = within(dialog).getByRole('button', { name: 'Approve user' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.approveUser).toHaveBeenCalledTimes(1);
    expect(api.approveUser).toHaveBeenCalledWith('u1');
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(confirmSpy).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(api.listUsers).toHaveBeenCalledTimes(2));
    confirmSpy.mockRestore();
  });

  it('Delete asks in a dialog and deletes once', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Person 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Person 1?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(api.deleteUser).toHaveBeenCalledWith('u1'));
    expect(api.deleteUser).toHaveBeenCalledTimes(1);
  });
});

describe('The signed-in admin', () => {
  it("can't delete their own account or change their own role, and is told why", async () => {
    api.listUsers.mockResolvedValue({ users: [person(1), { ...person(2), _id: 'me', role: 'admin' }], pagination: pageOf(1, 2) });
    renderPage();
    const del = await screen.findByRole('button', { name: 'Delete Person 2' }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    expect(del.title).toBe("You can't delete your own account");
    expect((screen.getByRole('button', { name: 'Delete Person 1' }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Person 2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit user' });
    expect((within(dialog).getByLabelText('Role') as HTMLSelectElement).disabled).toBe(true);
    expect(within(dialog).getByText("You can't change your own role.")).toBeTruthy();
    expect(within(dialog).queryByLabelText('Reset password (optional)')).toBeNull(); // their own: Account settings
  });

  it('a staff member can be made a To review lead, and the list says so', async () => {
    api.listUsers.mockResolvedValue({ users: [person(1, { canLeadReview: true })], pagination: pageOf(1, 1) });
    renderPage();
    expect(await screen.findByText('Leads review')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Person 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit user' });
    const box = within(dialog).getByRole('checkbox', { name: /Can lead To review/ }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledTimes(1));
    expect(api.updateUser.mock.calls[0][1]).toMatchObject({ canLeadReview: false });
  });

  it('an admin can reset someone else\'s password; a blank field leaves it unchanged', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Person 1' }));
    let dialog = await screen.findByRole('dialog', { name: 'Edit user' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledTimes(1));
    expect(api.updateUser.mock.calls[0][1]).not.toHaveProperty('password');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Person 1' }));
    dialog = await screen.findByRole('dialog', { name: 'Edit user' });
    const reset = within(dialog).getByLabelText('Reset password (optional)');
    fireEvent.change(reset, { target: { value: 'short' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Use at least 8 characters.')).toBeTruthy();
    expect(api.updateUser).toHaveBeenCalledTimes(1);

    fireEvent.change(reset, { target: { value: 'longenough1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledTimes(2));
    expect(api.updateUser.mock.calls[1][1]).toMatchObject({ password: 'longenough1' });
  });
});

describe('New user dialog', () => {
  it('shows inline errors instead of sending an empty form, and drops a field error once it is fixed', async () => {
    renderPage();
    await screen.findByText('Person 1');
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog', { name: 'New user' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(within(dialog).getByText('Enter a full name.')).toBeTruthy();
    expect(within(dialog).getByText('Enter an email address.')).toBeTruthy();
    expect(within(dialog).getByText('Enter a temporary password.')).toBeTruthy();
    const name = within(dialog).getByLabelText('Full name');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(name);
    expect(api.createUser).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'Nadia' } });
    expect(within(dialog).queryByText('Enter a full name.')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });

  it('has an outline Cancel, and opens empty again after a user was created', async () => {
    renderPage();
    await screen.findByText('Person 1');
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    let dialog = await screen.findByRole('dialog', { name: 'New user' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' }).className).toContain('btn-outline');
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Nadia Admin' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'nadia@example.com' } });
    const password = within(dialog).getByLabelText('Temporary password') as HTMLInputElement;
    expect(password.type).toBe('password');
    expect(password.required).toBe(true);
    expect(password.autocomplete).toBe('new-password');
    expect(password.minLength).toBe(8);
    expect(password.maxLength).toBe(72);
    expect(within(dialog).getByText('Share it with them. They can change it in Account settings.')).toBeTruthy();
    fireEvent.change(password, { target: { value: 'temp-pass-1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalledWith(expect.objectContaining({ name: 'Nadia Admin', email: 'nadia@example.com', password: 'temp-pass-1' })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New user' })).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    dialog = await screen.findByRole('dialog', { name: 'New user' });
    expect((within(dialog).getByLabelText('Full name') as HTMLInputElement).value).toBe('');
    expect((within(dialog).getByLabelText('Temporary password') as HTMLInputElement).value).toBe('');
  });

  const openNew = async () => {
    renderPage();
    await screen.findByText('Person 1');
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    return screen.findByRole('dialog', { name: 'New user' });
  };

  it('shows the server message when the password or email is rejected ({ "error": ... } body)', async () => {
    api.createUser.mockRejectedValue(new ApiError(409, { error: 'Email already registered' }, 'Email already registered'));
    const dialog = await openNew();
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Nadia' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'nadia@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Temporary password'), { target: { value: 'temp-pass-1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Email already registered');
  });

  it('asks before discarding typed work on Escape, and closes at once when nothing was typed', async () => {
    const dialog = await openNew();
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Nadia' } });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: 'Discard unsaved changes?' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'New user' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New user' })).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const again = await screen.findByRole('dialog', { name: 'New user' });
    fireEvent.click(within(again).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New user' })).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull();
  });
});
