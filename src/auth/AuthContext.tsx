import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import { mutate } from 'swr';
import {
  ApiError,
  clearToken,
  getStoredUser,
  getToken,
  setStoredUser,
  setToken,
} from '../api/client';
import * as api from '../api/endpoints';
import type { User } from '../api/endpoints';

export interface AuthState {
  user: User | null;
  token: string | null;
  ready: boolean;
  /** Why the start-up `/auth/me` check failed when the session itself may still be fine (server down, network
   *  error); the token is kept. `null` once a check succeeds. */
  authError: unknown;
  /** Run the start-up check again (the Retry on AuthGuard's error page). */
  retryAuth: () => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  // Re-fetch /auth/me and update the in-memory user. Call after a profile
  // edit (avatar upload, username change, etc.) so subscribers like the
  // Topbar avatar re-render with fresh data without a full reload.
  refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

/** Only the server saying "this session is not valid" ends it; a 5xx or a network failure says nothing about it. */
const sessionRejected = (err: unknown) => err instanceof ApiError && (err.status === 401 || err.status === 403);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => getStoredUser<User>());
  const [token, setTokenState] = useState<string | null>(() => getToken());
  // A stored session renders the app at once; the `/auth/me` check below runs in the background and signs out on a
  // 401/403. Only a first visit (token but no stored user) waits for it.
  const [ready, setReady] = useState(() => !!getToken() && getStoredUser<User>() != null);
  const [authError, setAuthError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const t = getToken();
      if (!t) {
        if (!cancelled) setReady(true);
        return;
      }
      try {
        const fresh = await api.me();
        if (cancelled) return;
        setUser(fresh);
        setStoredUser(fresh);
        setAuthError(null);
      } catch (err) {
        if (cancelled) return;
        if (sessionRejected(err)) {
          clearToken();
          setUser(null);
          setTokenState(null);
          setAuthError(null);
        } else {
          setAuthError(err);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retryAuth = useCallback(() => {
    setReady(false);
    setAttempt((n) => n + 1);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login({ username, password });
    setToken(res.access_token);
    setStoredUser(res.user);
    setTokenState(res.access_token);
    setUser(res.user);
    setAuthError(null);
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setTokenState(null);
    setAuthError(null);
    // Drop every cached response, so whoever signs in next in this tab never sees this user's lists.
    void mutate(() => true, undefined, { revalidate: false });
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) return;
    try {
      const fresh = await api.me();
      setUser(fresh);
      setStoredUser(fresh);
    } catch {
      // Swallow — surface state mismatch on the next protected nav instead
      // of breaking the in-progress save flow.
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, ready, authError, retryAuth, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}
