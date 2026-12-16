import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import NotFound from '../components/NotFound';

// Staff and interview managers share these routes; admins have no path restriction.
const STAFF_ALLOWED = [
  '/dashboard',
  '/leaderboard',
  '/accounts',
  '/transactions',
  '/account',
  '/plans',
  '/profile',
  '/report',
  '/weekly-plan',
  '/statistics',
  '/interviews',
  '/interview',
  '/resume',
  '/job-applies',
  '/bidders',
  '/bids',
  '/jobs',
];

export function RoleGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();

  if (!user) return null; // <AuthGuard /> handles the redirect

  if (user.role !== 'admin') {
    const allowed = STAFF_ALLOWED.some((p) => pathname === p || pathname.startsWith(p + '/'));
    // An old link to an admin page: say why it doesn't open instead of silently landing on Home.
    if (!allowed) return <NotFound kind="denied" />;
  }

  return <>{children}</>;
}
