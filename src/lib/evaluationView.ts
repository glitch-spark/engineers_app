/** Pure helpers for the round evaluation card. */

export const DIMENSION_LABELS: Record<string, string> = {
  relevance: 'Relevance',
  adaptation: 'Adaptation',
  evidence: 'Evidence',
  roleFit: 'Role fit',
  communication: 'Communication',
  depth: 'Depth',
  presence: 'Presence',
};

export const DIMENSION_ORDER = Object.keys(DIMENSION_LABELS);

export type ScoreTone = 'good' | 'ok' | 'weak';

export function scoreTone(score: number): ScoreTone {
  if (score >= 75) return 'good';
  if (score >= 55) return 'ok';
  return 'weak';
}

export const TONE_BADGE: Record<ScoreTone, string> = {
  good: 'badge-success',
  ok: 'badge-warning',
  weak: 'badge-danger',
};

export function isPending(ev: { status: string } | null | undefined): boolean {
  return ev?.status === 'pending';
}

/** Owner, admin, or the round's assigned user caller (the backend enforces the same rule). */
export function canRegenerateEvaluation(
  user: { id: string; role: string } | null | undefined,
  ownerId: string,
  round: { caller?: { enabled: boolean; callerKind?: string; callerId?: string | null } | null },
): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.id === ownerId) return true;
  const c = round.caller;
  return !!c && c.enabled && c.callerKind === 'user' && !!c.callerId && c.callerId === user.id;
}
