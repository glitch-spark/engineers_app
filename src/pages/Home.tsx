import { Link, Navigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import PublicPageLayout from '../components/auth/PublicPageLayout';
import LoadingSpinner from '../components/LoadingSpinner';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function Home() {
  const { user, ready } = useAuth();
  useDocumentTitle('Welcome');

  if (!ready) {
    return (
      <div className="auth-shell auth-shell-simple flex min-h-[100dvh] items-center justify-center">
        <LoadingSpinner text="Loading…" />
      </div>
    );
  }

  // Signed in: straight to the dashboard, without showing the welcome card first.
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <PublicPageLayout kicker="Engineer workspace">
      <div className="auth-card auth-card-glass auth-card-actions">
        <header className="auth-card-header">
          <h1 className="auth-card-title">Welcome</h1>
          <p className="auth-card-subtitle">
            Sign in to your dashboard, or create an account to join the team.
          </p>
        </header>

        <div className="flex flex-col gap-3">
          <Link to="/login" className="auth-btn-primary">
            Sign in
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link to="/register" className="auth-btn-secondary">
            Create account
          </Link>
        </div>
      </div>

      <p className="auth-footer mt-6">
        Internal team tool — ask your admin if you need access.
      </p>
    </PublicPageLayout>
  );
}
