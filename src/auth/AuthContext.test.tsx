// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import useSWR from 'swr';

// An API base URL keeps the client's dev-mode warning out of the test output.
vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});
const api = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn() }));
vi.mock('../api/endpoints', () => api);

import { ApiError } from '../api/client';
import { AuthProvider } from './AuthContext';
import { AuthGuard } from './AuthGuard';
import { useAuth } from './useAuth';

const TOKEN_KEY = 'engineersapp_token';
const USER = { _id: 'u1', username: 'ann', role: 'admin' };
// The flags main.tsx sets on BrowserRouter (also keeps React Router's upgrade notice out of the output).
const FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

beforeEach(() => {
  localStorage.setItem(TOKEN_KEY, 'tok');
  localStorage.setItem('engineersapp_user', JSON.stringify(USER));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

const renderApp = () =>
  render(
    <MemoryRouter initialEntries={['/jobs']} future={FUTURE}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<p>login page</p>} />
          <Route path="*" element={<AuthGuard><p>app</p></AuthGuard>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );

describe('AuthContext start-up check', () => {
  it('a stored session shows the app at once; /auth/me checks in the background', async () => {
    let answer!: (u: typeof USER) => void;
    api.me.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    renderApp();
    expect(screen.getByText('app')).toBeTruthy(); // no full-screen spinner while /auth/me is in flight
    answer(USER);
    expect(await screen.findByText('app')).toBeTruthy();
  });

  it('a 500 from /auth/me with a stored user keeps the app and the token (pages show their own errors)', async () => {
    api.me.mockRejectedValue(new ApiError(500, null, 'HTTP 500'));
    renderApp();
    await Promise.resolve();
    expect(await screen.findByText('app')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok');
  });

  describe('first visit (a token but no stored user yet)', () => {
    beforeEach(() => localStorage.removeItem('engineersapp_user'));

    it('a 500 keeps the token and shows Retry', async () => {
      api.me.mockRejectedValueOnce(new ApiError(500, null, 'HTTP 500')).mockResolvedValueOnce(USER);
      renderApp();

      const retry = await screen.findByRole('button', { name: 'Retry' });
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain("Can't reach the server");
      expect(alert.textContent).not.toContain('HTTP 500');
      expect(localStorage.getItem(TOKEN_KEY)).toBe('tok');
      expect(screen.queryByText('login page')).toBeNull();

      fireEvent.click(retry);
      expect(await screen.findByText('app')).toBeTruthy();
      expect(api.me).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(TOKEN_KEY)).toBe('tok');
    });

    it('a network failure keeps the token too', async () => {
      api.me.mockRejectedValue(new TypeError('Failed to fetch'));
      renderApp();
      expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(localStorage.getItem(TOKEN_KEY)).toBe('tok');
    });

    it('someone stuck on a server that keeps failing can still sign out', async () => {
      api.me.mockRejectedValue(new ApiError(502, null, 'Bad Gateway'));
      renderApp();
      fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
      expect(await screen.findByText('login page')).toBeTruthy();
      expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    });
  });

  it('a 401 clears the token', async () => {
    api.me.mockRejectedValue(new ApiError(401, null, 'HTTP 401'));
    renderApp();
    expect(await screen.findByText('login page')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('a 403 clears the token', async () => {
    api.me.mockRejectedValue(new ApiError(403, null, 'Forbidden'));
    renderApp();
    expect(await screen.findByText('login page')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});

describe('logout', () => {
  it('clears the SWR cache, so the next user never sees these rows', async () => {
    api.me.mockResolvedValue(USER);
    function Page() {
      const { logout } = useAuth();
      const { data } = useSWR('auth-test/rows', async () => 'secret rows');
      return (
        <>
          <p>{data ?? 'no rows'}</p>
          <button type="button" onClick={logout}>Sign out</button>
        </>
      );
    }
    render(
      <MemoryRouter future={FUTURE}>
        <AuthProvider>
          <Page />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('secret rows')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('no rows')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
