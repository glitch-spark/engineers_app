import { Link } from 'react-router-dom';
import { Compass, Lock } from 'lucide-react';
import { EmptyState } from './states';

/** Full-page message for a URL nobody can open (`kind="missing"`) or one this role can't (`kind="denied"`), instead
 *  of silently landing on Home with no idea why. */
export default function NotFound({ kind = 'missing' }: { kind?: 'missing' | 'denied' }) {
  const denied = kind === 'denied';
  return (
    <div className="shell-content flex min-h-dvh items-center justify-center p-4">
      <EmptyState
        className="w-full max-w-md"
        icon={denied ? <Lock size={28} /> : <Compass size={28} />}
        title={denied ? "You don't have access to this page" : 'Page not found'}
        description={denied
          ? 'Ask an admin if you need it.'
          : 'The link may be old or mistyped.'}
        action={<Link to="/dashboard" className="btn btn-sm">Go to Home</Link>}
      />
    </div>
  );
}
