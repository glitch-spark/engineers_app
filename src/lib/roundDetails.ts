/** Pure helpers for a round's interviewers, meeting link and type. */
import type { RoundInterviewer } from '../api/endpoints';

/** Server cap on interviewers per round. */
export const MAX_INTERVIEWERS = 20;

export const INTERVIEW_TYPE_OPTIONS = [
  { value: 'phone', label: 'Phone' },
  { value: 'video', label: 'Video' },
  { value: 'onsite', label: 'On-site' },
  { value: 'other', label: 'Other' },
] as const;

export function interviewTypeLabel(type: string | null | undefined): string {
  return INTERVIEW_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? '';
}

/** True only for an absolute http(s) URL: the one kind that may become an href. */
export function isHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const p = new URL(url.trim()).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}

let counter = 0;
/** A new empty interviewer row (client-made id, kept by the server). */
export function blankInterviewer(): RoundInterviewer {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 10);
  return { id: `i${Date.now().toString(36)}${counter}${rand}`, name: '', roleTitle: '', linkedinUrl: '', notes: '', background: '' };
}

/** The list the round PATCH gets: fields trimmed, rows without a name dropped (the server drops them too). */
export function interviewersFromForm(rows: RoundInterviewer[]): RoundInterviewer[] {
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name.trim(),
      roleTitle: r.roleTitle.trim(),
      linkedinUrl: r.linkedinUrl.trim(),
      notes: r.notes.trim(),
      background: r.background.trim(),
    }))
    .filter((r) => r.name);
}
