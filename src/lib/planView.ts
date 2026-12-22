/**
 * What the Plans page shows, from the signed-in user and the URL. Pure, so it can be tested.
 *
 * - Every signed-in user may open the team view and any teammate's page (`?user=<id>`), read-only.
 * - Staff land on their own, editable page; `view=team` shows the team; `?user=<their own id>` is their own page
 *   (editable).
 * - Admins land on the team view and every page they open is read-only (they write no plans).
 */
export type PlanView = {
  /** Whose page to read: a teammate's id, or undefined for the viewer's own (or the team view). */
  viewUser: string | undefined;
  readOnly: boolean;
  /** Everyone instead of one person. */
  teamView: boolean;
};

export function planView(a: {
  isAdmin: boolean;
  userId: string | undefined;
  user: string | null;
  view: string | null;
}): PlanView {
  const raw = a.user || undefined;
  // The viewer's own id is their own page: no `userId` on the requests.
  const viewUser = raw && (a.isAdmin || raw !== a.userId) ? raw : undefined;
  const readOnly = a.isAdmin || (!!viewUser && viewUser !== a.userId);
  const teamView = !viewUser && (a.isAdmin || a.view === 'team');
  return { viewUser, readOnly, teamView };
}

/** The first part of every cached read that shows a plan, a goal or a standup: Plans' own and Home's. */
export const PLAN_KEYS = ['week-plan', 'day-plan', 'team-day', 'team-report', 'home-day', 'home-week', 'team-today'];
