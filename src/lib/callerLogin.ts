import type { CallerLogin } from '../api/endpoints';

export function loginChip(login: CallerLogin): { label: string; tone: 'neutral' | 'success' | 'warning'; title: string } {
  switch (login.state) {
    case 'none':
      return { label: 'No login', tone: 'neutral', title: 'Cannot sign in to the desktop app' };
    case 'temporary':
      return { label: 'Temporary password', tone: 'warning', title: 'Has not changed the password a manager set' };
    case 'active':
      return {
        label: 'Active',
        tone: 'success',
        title: login.lastLoginAt ? `Last sign-in ${new Date(login.lastLoginAt).toLocaleDateString()}` : 'Has not signed in yet',
      };
    case 'closed':
      return { label: 'Closed', tone: 'neutral', title: 'Sign-in is closed' };
  }
}

export function loginActions(login: CallerLogin): Array<'create' | 'reset' | 'close' | 'reopen'> {
  if (login.state === 'none') return ['create'];
  if (login.state === 'closed') return ['reset', 'reopen'];
  return ['reset', 'close'];
}
