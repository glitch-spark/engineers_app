// Per-profile chips on the Jobs page rows.
import type { JobProfileItem } from '../api/endpoints.ts';
import { relativeTime } from './bidsWords.ts';

export type ChipTone = 'fixed' | 'tailored' | 'tailoring' | 'todo' | 'applied' | 'muted';

export function chipText(p: JobProfileItem, minMatch: number, now = Date.now()): string {
  if (p.appliedAt) return `✓ ${p.name} applied ${relativeTime(p.appliedAt, now)}`;
  switch (p.state) {
    case 'fixed': return `${p.name} · Fixed ${p.score}`;
    case 'low': return p.score == null ? `${p.name} · low match` : `${p.name} · fixed ${p.score} < ${minMatch}`;
    case 'tailored': return `${p.name} ✓ tailored`;
    case 'tailoring': return `${p.name} · tailoring…`;
    case 'failed': return `${p.name} · tailoring failed`;
    case 'needs_tailor': return `${p.name} · needs tailoring`;
    case 'not_eligible': return `${p.name} · not eligible`;
    case 'no_fit': return `${p.name} · no fit`;
  }
}

export function chipTone(p: JobProfileItem): ChipTone {
  if (p.appliedAt) return 'applied';
  switch (p.state) {
    case 'fixed': case 'low': return 'fixed';
    case 'tailored': return 'tailored';
    case 'tailoring': return 'tailoring';
    case 'needs_tailor': case 'failed': return 'todo';
    default: return 'muted';
  }
}

/** Caps only when more than one chip would be hidden ("+1 more" is never worth a chip). */
export function capChips<T>(items: T[], max = 3): { shown: T[]; more: number } {
  return items.length > max + 1 ? { shown: items.slice(0, max), more: items.length - max } : { shown: items, more: 0 };
}
