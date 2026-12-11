import type { CallerLogin } from '../api/endpoints';
import { formatDate } from './dates';

export function loginChip(login: CallerLogin, archived = false): { label: string; tone: 'neutral' | 'success' | 'warning'; title: string } {
  // The app's one date format ("Dec 1, 2026"), not the browser's locale.
  const date = login.lastLoginAt && formatDate(login.lastLoginAt) !== '—' ? formatDate(login.lastLoginAt) : '';
  let chip: { label: string; tone: 'neutral' | 'success' | 'warning'; title: string };
  switch (login.state) {
    case 'none':
      chip = { label: 'No login', tone: 'neutral', title: 'Cannot sign in to the desktop app.' };
      break;
    case 'temporary':
      chip = {
        label: 'Temporary password',
        tone: 'warning',
        title: `Still on the password a manager set. Ask them to change it in Settings.${date ? ` Last sign-in ${date}.` : ''}`,
      };
      break;
    case 'active':
      chip = { label: 'Active', tone: 'success', title: date ? `Last sign-in ${date}.` : 'Has not signed in yet.' };
      break;
    case 'closed':
      chip = { label: 'Closed', tone: 'neutral', title: 'Sign-in is closed.' };
      break;
  }
  return archived ? { ...chip, tone: 'neutral', title: `${chip.title} Archived: cannot sign in.` } : chip;
}

export function loginActions(login: CallerLogin): Array<'create' | 'reset' | 'close' | 'reopen'> {
  if (login.state === 'none') return ['create'];
  if (login.state === 'closed') return ['reset', 'reopen'];
  return ['reset', 'close'];
}
