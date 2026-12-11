import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import LoadingSpinner from '../components/LoadingSpinner';
import Button from '../components/Button';
import { friendlyMessage } from '../lib/notify';

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, ready, authError, retryAuth } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="shell-content flex min-h-dvh items-center justify-center">
        <LoadingSpinner size="lg" text="Loading…" />
      </div>
    );
  }

  // The session check failed for a reason other than "signed out" (server down, offline): keep the session and let
  // the person try again instead of sending them to the sign-in page.
  if (authError) {
    return (
      <div className="shell-content flex min-h-dvh items-center justify-center p-4">
        <div role="alert" className="alert-error w-full max-w-md space-y-3">
          <p className="font-semibold">Can&apos;t reach the server</p>
          <p className="break-words">{friendlyMessage(authError, 'Check your connection and try again.')}</p>
          <Button variant="outline" size="sm" onClick={retryAuth}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return <>{children}</>;
}
