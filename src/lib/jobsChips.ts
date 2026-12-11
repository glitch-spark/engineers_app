// Per-profile chips on the Jobs page rows.
import type { JobProfileItem } from '../api/endpoints.ts';
import { relativeTime } from './bidsWords.ts';

export type ChipTone = 'fixed' | 'tailored' | 'tailoring' | 'todo' | 'failed' | 'ready' | 'applied' | 'muted';

/** The one colour map for a profile's status: the table's chips and the side panel's pills. A failed tailoring is red
 *  (an error), not the "to tailor" tone. */
export const TONE_CLASS: Record<ChipTone, string> = {
  fixed: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  tailored: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  tailoring: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  todo: 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300',
  failed: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  ready: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  applied: 'bg-emerald-50 font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  muted: 'bg-zinc-50 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400',
};

/** A status in a few words (the panel's pill; the chips add the profile name). Applied > To apply > state. */
export function statusLabel(p: JobProfileItem, minMatch: number): string {
  if (p.appliedAt) return 'Applied';
  if (p.readyAt) return 'To apply';
  switch (p.state) {
    case 'fixed': return 'Fixed resume';
    case 'low': return p.score == null ? 'Low match' : `Below ${minMatch}`;
    case 'tailored': return 'Tailored';
    case 'tailoring': return 'Tailoring…';
    case 'failed': return 'Tailoring failed';
    case 'needs_tailor': return 'To tailor';
    case 'not_eligible': return 'Not eligible';
    case 'no_fit': return 'No fit';
  }
}

export function chipText(p: JobProfileItem, minMatch: number, now = Date.now()): string {
  if (p.appliedAt) return `✓ ${p.name} applied ${relativeTime(p.appliedAt, now)}`;
  if (p.readyAt) return `${p.name} · to apply`;
  switch (p.state) {
    case 'fixed': return `${p.name} · Fixed ${p.score}`;
    case 'low': return p.score == null ? `${p.name} · low match` : `${p.name} · fixed ${p.score} < ${minMatch}`;
    case 'tailored': return `${p.name} ✓ tailored`;
    case 'tailoring': return `${p.name} · tailoring…`;
    case 'failed': return `${p.name} · tailoring failed`;
    case 'needs_tailor': return `${p.name} · to tailor`;
    case 'not_eligible': return `${p.name} · not eligible`;
    case 'no_fit': return `${p.name} · no fit`;
  }
}

export function chipTone(p: JobProfileItem): ChipTone {
  if (p.appliedAt) return 'applied';
  if (p.readyAt) return 'ready';
  switch (p.state) {
    case 'fixed': case 'low': return 'fixed';
    case 'tailored': return 'tailored';
    case 'tailoring': return 'tailoring';
    case 'needs_tailor': return 'todo';
    case 'failed': return 'failed';
    default: return 'muted';
  }
}

/** Caps only when more than one chip would be hidden ("+1 more" is never worth a chip). */
export function capChips<T>(items: T[], max = 3): { shown: T[]; more: number } {
  return items.length > max + 1 ? { shown: items.slice(0, max), more: items.length - max } : { shown: items, more: 0 };
}
