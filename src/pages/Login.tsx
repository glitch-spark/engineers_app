import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { ApiError, takeLoginReturn } from '../api/client';
import { friendlyMessage, notify } from '../lib/notify';
import AuthShell from '../components/auth/AuthShell';
import Spinner from '../components/Spinner';

/** Fixed notices other pages can pass in router state (`{ notice: 'pending' }`). Text from the URL is never shown, so
 *  a crafted link can't put its own words on the sign-in page. */
const NOTICES = {
  pending: 'Account created. An admin must approve your account before you can sign in.',
  registered: 'Account created. Sign in with your username or email and your new password.',
} as const;
type NoticeKey = keyof typeof NOTICES;

/** Where to go after signing in: the page the guard bounced us from, when it is a local path; else the dashboard. */
function returnPath(state: unknown): string {
  const stored = takeLoginReturn();
  const from = (state as { from?: unknown } | null)?.from ?? stored;
  const isLogin = typeof from === 'string' && (from === '/login' || from.startsWith('/login?'));
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !isLogin) return from;
  return '/dashboard';
}

function noticeFrom(state: unknown): NoticeKey | null {
  const key = (state as { notice?: unknown } | null)?.notice;
  return typeof key === 'string' && key in NOTICES ? (key as NoticeKey) : null;
}

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const { login, user, ready } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Read once: the notice is dropped from the history entry, so a reload doesn't show it again.
  const [notice] = useState(() => noticeFrom(location.state));
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!noticeFrom(location.state)) return;
    const { notice: _drop, ...rest } = (location.state ?? {}) as Record<string, unknown>;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: Object.keys(rest).length ? rest : null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Already signed in (an old tab, a bookmark): go to the dashboard. Not while signing in, so the post-sign-in
  // navigate to the return path wins.
  if (ready && user && !isLoading) return <Navigate to="/dashboard" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (!username.trim() || !password.trim()) {
      setError('Enter both your username and password.');
      (username.trim() ? passwordRef : usernameRef).current?.focus();
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      await login(username, password);
      notify.success('Signed in');
      navigate(returnPath(location.state), { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('Invalid username or password. Please try again.');
      } else {
        setError(friendlyMessage(err, "Couldn't sign you in. Try again."));
      }
      setIsLoading(false);
      // The fields were only read-only (never disabled) while signing in, so focus is still in the form: put it on
      // the password, ready to type again.
      requestAnimationFrame(() => {
        passwordRef.current?.focus();
        passwordRef.current?.select();
      });
    }
  };

  return (
    <AuthShell mode="login" title="Welcome back" subtitle="Sign in with your username or email.">
      <form onSubmit={submit} className="space-y-5" noValidate aria-busy={isLoading || undefined}>
        {notice && (
          <p role="status" className="banner-info rounded-xl px-3.5 py-2.5 text-sm text-sky-800 dark:text-sky-200">
            {NOTICES[notice]}
          </p>
        )}
        {error && (
          <p id="login-error" role="alert" className="alert-error rounded-xl px-3.5 py-2.5">
            {error}
          </p>
        )}
        <div className="space-y-1.5">
          <label htmlFor="username" className="auth-label">Username or email</label>
          <input
            ref={usernameRef}
            id="username"
            name="username"
            className="auth-input"
            placeholder="you@company.com"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
            readOnly={isLoading}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="auth-label">Password</label>
          <input
            ref={passwordRef}
            id="password"
            name="password"
            className="auth-input"
            placeholder="Your password"
            type="password"
            autoComplete="current-password"
            enterKeyHint="go"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
            readOnly={isLoading}
          />
          <p className="auth-muted text-xs">Forgot your password? Ask an admin to reset it.</p>
        </div>

        <button type="submit" className="auth-btn-primary w-full" disabled={isLoading} aria-busy={isLoading || undefined}>
          {isLoading ? (
            <>
              <Spinner size="sm" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight className="h-4 w-4" aria-hidden />
            </>
          )}
        </button>
      </form>

      <div className="auth-divider">
        <p className="auth-muted mb-4 text-center text-sm">New here?</p>
        <Link to="/register" className="auth-btn-secondary w-full">
          Create account
        </Link>
      </div>
    </AuthShell>
  );
}
