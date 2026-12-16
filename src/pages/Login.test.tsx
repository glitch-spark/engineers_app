// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../api/client';
import { notify } from '../lib/notify';

const auth = vi.hoisted(() => ({ login: vi.fn(), user: null as unknown, ready: true }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => auth }));

import LoginPage from './Login';

// `notify` is a plain object: spying on its method is enough (no module mock).
const toast = { success: vi.spyOn(notify, 'success').mockImplementation(() => '') };

function renderAt(entry: string | { pathname: string; search?: string; state?: unknown }) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<p>Dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

// jsdom's select() on an input hangs the test worker; browsers handle it, so the tests don't call it.
let selectSpy: { mockRestore: () => void };
beforeEach(() => {
  auth.login.mockReset();
  auth.user = null;
  selectSpy = vi.spyOn(HTMLInputElement.prototype, 'select').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  selectSpy.mockRestore();
  toast.success.mockClear();
});

describe('Sign in', () => {
  it('a signed-in user who opens the page goes to the dashboard', () => {
    auth.user = { id: 'u1', role: 'staff' };
    renderAt('/login');
    expect(screen.getByText('Dashboard')).toBeTruthy();
  });

  it('tells people who forgot their password what to do', () => {
    renderAt('/login');
    expect(screen.getByText('Forgot your password? Ask an admin to reset it.')).toBeTruthy();
  });

  it('a ?message= in the link is never shown as an official message', () => {
    renderAt('/login?message=Your%20account%20was%20upgraded.%20Call%20us');
    expect(screen.queryByText(/account was upgraded/)).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows the notice the sign-up page passes along (not as a success toast)', () => {
    renderAt({ pathname: '/login', state: { notice: 'pending' } });
    expect(screen.getByRole('status').textContent).toMatch(/An admin must approve your account/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps the fields focusable while signing in and puts focus back after a wrong password', async () => {
    let fail: () => void = () => {};
    auth.login.mockImplementation(() => new Promise((_resolve, reject) => {
      fail = () => reject(new ApiError(401, null, 'Invalid credentials'));
    }));
    renderAt('/login');
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: 'sam' } });
    fireEvent.change(password, { target: { value: 'wrong-pass' } });
    password.focus();
    fireEvent.submit(password.closest('form')!);
    expect(password.disabled).toBe(false);
    expect(password.readOnly).toBe(true);
    expect(screen.getByRole('button', { name: 'Signing in…' }).getAttribute('aria-busy')).toBe('true');
    fail();
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(password));
    expect(password.readOnly).toBe(false);
  });

  it('never shows a raw HTTP status when the server is down', async () => {
    auth.login.mockRejectedValue(new ApiError(502, null, 'HTTP 502'));
    renderAt('/login');
    fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: 'sam' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever1' } });
    fireEvent.submit(screen.getByLabelText('Password').closest('form')!);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/HTTP/);
    expect(alert.textContent).toMatch(/server had a problem/);
  });
});
