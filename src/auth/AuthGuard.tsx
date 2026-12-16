import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import LoadingSpinner from '../components/LoadingSpinner';
import Button from '../components/Button';
import { ErrorState } from '../components/states';

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, ready, authError, retryAuth, logout } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="shell-content flex min-h-dvh items-center justify-center">
        <LoadingSpinner size="lg" text="Loading…" />
      </div>
    );
  }

  // The session check failed for a reason other than "signed out" (server down, offline): keep the session and let
  // the person try again instead of sending them to the sign-in page. With a stored user the app is already on
  // screen and each page shows its own load error, so this full-page error is only for a first visit.
  if (authError && !user) {
    return (
      <div className="shell-content flex min-h-dvh items-center justify-center p-4">
        <ErrorState
          title="Can't reach the server"
          error={authError}
          onRetry={retryAuth}
          action={
            <Button variant="outline" size="sm" onClick={logout}>
              Sign out
            </Button>
          }
          className="w-full max-w-md break-words"
        />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return <>{children}</>;
}
