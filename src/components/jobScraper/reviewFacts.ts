import type { DayJob, ReviewStatus } from '../../api/endpoints';
import { ROLE_LABEL, SENIORITY_LABEL, SIZE_BAND_LABEL, WORK_MODE_LABEL, parseUtc } from '../../lib/jobScraperFilters';

type Facts = Pick<DayJob, 'role' | 'sizeBand' | 'facts'>;

export const ageHours = (postedAt: string, now: Date) => Math.max(0, Math.floor((now.getTime() - parseUtc(postedAt).getTime()) / 3_600_000));

/** "5h" / "3d"; empty when the posting date is unknown. */
export function postedAge(postedAt: string | null, now = new Date()) {
  if (!postedAt) return '';
  // A bare date ("2026-12-04", the Jobs rows) is midnight UTC.
  const h = ageHours(postedAt.length === 10 ? `${postedAt}T00:00:00` : postedAt, now);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** The Jobs review's grey "Backend · Senior · Remote · 5k+": role, seniority, work mode, company size (unknowns left out). */
export function jobFit({ role, sizeBand, facts }: Facts) {
  const seniority = facts?.seniority && (SENIORITY_LABEL[facts.seniority as keyof typeof SENIORITY_LABEL] ?? facts.seniority);
  const mode = facts?.workMode && facts.workMode !== 'unknown' ? WORK_MODE_LABEL[facts.workMode] : '';
  return [role !== 'unknown' && ROLE_LABEL[role], seniority, mode, sizeBand !== 'unknown' && SIZE_BAND_LABEL[sizeBand]].filter(Boolean).join(' · ');
}

/** The amber line: what the old fact tags flagged (clearance, work authorization) plus a non-engineering role. */
export function jobWarning({ role, facts }: Facts) {
  return [
    facts?.clearance === 'required' && 'May need a security clearance',
    facts?.workAuth === 'citizens_only' && 'US citizens only',
    facts?.workAuth === 'no_sponsorship' && 'No visa sponsorship',
    role === 'non_swe' && 'May not be a software role',
  ].filter(Boolean).join(' · ');
}

const CHECK_TEXT: Record<string, string> = {
  clearance: 'May need a security clearance', remote: 'May not be remote', freshness: 'Posting may be old',
  area: 'Remote only in some areas', location: 'Location may not fit',
};

/** The same amber line for a Jobs row's failed checks (gate names, or "needs description" and the like). */
export const checksWarning = (checks: string[]) =>
  checks.map((c) => CHECK_TEXT[c] ?? c.charAt(0).toUpperCase() + c.slice(1)).join(' · ');

export const DECIDED: Record<Exclude<ReviewStatus, 'new'>, { text: string; className: string }> = {
  approved: { text: '✓ Approved', className: 'font-semibold text-emerald-700 dark:text-emerald-400' },
  // a reviewer's Approve: waits on the Approved step for a lead's check (pending, so amber with words, not colour only)
  proposed: { text: '✓ Approved · awaiting check', className: 'font-semibold text-amber-700 dark:text-amber-400' },
  skipped: { text: 'Skipped', className: 'font-semibold text-muted' },
};

/** Compact table and toolbar buttons: the shared small size (docs/ui-ux-guidelines.md §4). */
export const APPROVE_SM = 'btn-success btn-sm';
export const SKIP_SM = 'btn-outline btn-sm';
