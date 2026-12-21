// Profiles list helpers: who bid and interviewed, the ▲/▼ against the platform and what a profile has set up. Value
// imports carry `.ts`, so Node's test runner loads this file as is (tests/profileList.test.mjs).
import type {
  CompareStats, Idle, ProfileAlerts, ResumePrompt, SetupUnit,
} from '../api/endpoints';
import { conversionVerdict, tailorVerdict, type Verdict } from './profileAttention.ts';
import { setupStrip, tailoringSetUp } from './profileSetup.ts';

type AppliedByCounts = {
  selfAppliedInterviews?: number | null;
  bidderAppliedInterviews?: number | null;
  unsetAppliedInterviews?: number | null;
};

const count = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US');

/** The Interviews column's second line: who applied for the job (`2 self · 1 bidder`), plus `· N not set` only when
 *  some interviews have no "Applied by"; null with no interviews (nothing to split). */
export function interviewsAppliedBy(m: AppliedByCounts): string | null {
  if (!(m.selfAppliedInterviews ?? 0) && !(m.bidderAppliedInterviews ?? 0) && !(m.unsetAppliedInterviews ?? 0)) return null;
  const parts = [`${count(m.selfAppliedInterviews)} self`, `${count(m.bidderAppliedInterviews)} bidder`];
  if ((m.unsetAppliedInterviews ?? 0) > 0) parts.push(`${count(m.unsetAppliedInterviews)} not set`);
  return parts.join(' · ');
}

const joinParts = (parts: [string, number | null | undefined][]) => {
  const kept = parts.filter(([, n]) => (n ?? 0) > 0).map(([name, n]) => `${name}: ${count(n)}`);
  return kept.length ? kept.join(', ') : null;
};

/** The Bids column's second line: `Self: 10, Bo: 1, Kim: 3` (each bidder by name), zeros left out; null with no bids.
 *  An older server sends no names: `Self: 5, Bidders: 7`. */
export function bidsBreakdown(m: {
  selfBids: number; bidderBids: number; bidderBidsBy?: { name: string; bids: number }[];
}): string | null {
  return joinParts([
    ['Self', m.selfBids],
    ...(m.bidderBidsBy ? m.bidderBidsBy.map((b): [string, number] => [b.name, b.bids]) : [['Bidders', m.bidderBids] as [string, number]]),
  ]);
}

/** The Interviews column's second line: who took the rounds, `Self: 5, Kim: 4, Bo: 5` (each caller by name), zeros
 *  left out; null with no interviews. An older server sends no names: `Self: 1, Callers: 2`. */
export function interviewsBreakdown(m: {
  selfInterviews: number; callerInterviews: number; callerInterviewsBy?: { name: string; interviews: number }[];
}): string | null {
  return joinParts([
    ['Self', m.selfInterviews],
    ...(m.callerInterviewsBy
      ? m.callerInterviewsBy.map((c): [string, number] => [c.name, c.interviews])
      : [['Callers', m.callerInterviews] as [string, number]]),
  ]);
}

/** Interviews per bid on the list: two decimals under 1% (`0.62%`; most profiles sit there), else one (`1.1%`). */
export function fmtListRate(x: number): string {
  const pct = x * 100;
  return `${pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}%`;
}

const DASH = '—';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const score = (x: number | null) => (x == null ? DASH : String(Math.round(x)));

export type BandCell = {
  key: 'bids' | 'rate' | 'pass' | 'tailor'; label: string; mine: string; all: string; note: string | null; dir: Verdict;
  /** good / bad: the verdict's colour; thin: too few to judge (grey); null: neutral. */
  tone: 'good' | 'bad' | 'thin' | null;
  /** Mine minus the platform, spelled out: `+51%` (relative), `−11 pts`, `+4`; null when either side is missing. */
  gap: string | null;
  /** Both values scaled to the larger one (0–1) for the two bars; null when either is missing. */
  bar: { mine: number; all: number } | null;
};

export const signed = (n: number, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}${unit}`;
export const bars = (m: number | null, a: number | null) => {
  if (m == null || a == null) return null;
  const max = Math.max(m, a);
  return max > 0 ? { mine: m / max, all: a / max } : null;
};

/** Rounds passed: `0 of 1 passed`; `no results yet` when the profile has interviews but no round has a
 *  result; null otherwise. */
export function passDetail(
  rounds: { decided: number; passed: number } | null | undefined, interviews: number,
): string | null {
  if (!rounds) return null;
  if (rounds.decided) return `${count(rounds.passed)} of ${count(rounds.decided)} passed`;
  return interviews > 0 ? 'no results yet' : null;
}

/** How long a profile has gone without: "16 days" up to 20 days, then whole weeks; "over N weeks" past the lookback; null from an older server. */
export function idleText(a: Idle): string | null {
  if (a.idleDays == null) return null;
  const weeks = Math.floor(a.idleDays / 7);
  if (a.capped) return `over ${weeks} weeks`;
  return a.idleDays < 21 ? `${a.idleDays} days` : `${weeks} weeks`;
}

export type TopChip = { kind: 'lead' | 'near' | 'far'; text: string };
/** Mine against the region's best on the platform: a chip for my standing (none when I have no qualifying profile)
 *  and the leader to look up (`Gabriel Kerr (Yuari) 4`; null when I lead). */
export type PlatformTop = { chip: TopChip | null; leader: string | null };

type Kept = { owner: string; alerts: ProfileAlerts | null };

/** The alerts to show: the fresh ones once the metrics loaded (`fresh` null = none for this list), else the last ones
 *  while the same owner's next date range loads (alerts ignore the date filter), never another owner's. */
export function keptAlerts(prev: Kept | null, owner: string, fresh: ProfileAlerts | null | undefined): Kept | null {
  if (fresh !== undefined) return { owner, alerts: fresh };
  return prev && prev.owner === owner ? prev : null;
}

/** The list and the benchmark measured the same days: only then do the rows compare them. */
export function windowsMatch(
  list: { comparedFrom?: string | null; comparedTo?: string | null },
  bench: { comparedFrom: string | null; end: string } | undefined,
): boolean {
  return !!bench && !!list.comparedFrom && !!list.comparedTo
    && list.comparedFrom === bench.comparedFrom && list.comparedTo === bench.end;
}

/** `Nov 5` for an ISO day, read as UTC so it never shifts with the viewer's time zone. */
export const shortDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** ▲ / ▼ on a row's Interview rate or Resume score against all profiles, by the Metrics tab's rules; null when
 *  not clearly different or nothing to compare. */
export function rowArrow(
  kind: 'rate' | 'tailor', compare: CompareStats | null | undefined, all: CompareStats | null, comparedFrom: string,
): { dir: 'up' | 'down'; title: string; value: string } | null {
  if (!compare || !all) return null;
  let dir: Verdict = null;
  let value = '';
  let text = '';
  if (kind === 'rate' && all.interviewsPerBid != null && compare.interviewsPerBid != null) {
    dir = conversionVerdict(compare, all.interviewsPerBid);
    value = fmtListRate(compare.interviewsPerBid);
    text = `${value} · platform average ${fmtListRate(all.interviewsPerBid)}`;
  } else if (kind === 'tailor' && all.tailorScore.avg != null && compare.tailorScore.avg != null) {
    dir = tailorVerdict(compare, all.tailorScore.avg);
    value = score(compare.tailorScore.avg);
    text = `tailor score ${value} · platform average ${score(all.tailorScore.avg)}`;
  }
  return dir ? { dir, value, title: `Since ${shortDay(comparedFrom)}: ${text}` } : null;
}

/** The compared window's first day when it starts after the range's (All time: always), so the page labels the
 *  compared numbers apart from the range's; null when both cover the same days or nothing was compared. */
export function sinceDay(rangeFrom: string | null, comparedFrom: string | null | undefined): string | null {
  if (!comparedFrom) return null;
  return !rangeFrom || comparedFrom > rangeFrom ? comparedFrom : null;
}

/** What a profile has set up: fixed resumes and tailoring units (only when tailoring is set up), with the Profile tab's
 *  warnings. An older server sends no `setupUnits`: units are counted, nothing is judged. */
export function setupText(acc: {
  resumes?: unknown[] | null; resumePrompts?: unknown[] | null; setupUnits?: SetupUnit[]; setupDefaultId?: string | null;
}): { text: string; warnings: string[] } {
  const parts: string[] = [];
  const fixed = acc.resumes?.length ?? 0;
  if (fixed) parts.push(`${fixed} fixed`);
  let warnings: string[] = [];
  if (acc.setupUnits) {
    const prompts = acc.setupUnits.map((u): ResumePrompt => ({
      id: u.id, name: u.name, roles: u.roles, body: u.hasPrompt ? 'x' : '', templateHtml: u.hasTemplate ? 'x' : '',
    }) as ResumePrompt);
    if (prompts.length && tailoringSetUp(prompts)) {
      parts.push(plural(prompts.length, 'unit', 'units'));
      const defaultId = prompts.some((p) => p.id === acc.setupDefaultId) ? (acc.setupDefaultId as string) : prompts[0].id;
      warnings = setupStrip({}, { prompts, defaultId, screeningPrompt: '', coverLetterPrompt: '' }).warnings;
    }
  } else if (acc.resumePrompts?.length) {
    parts.push(plural(acc.resumePrompts.length, 'unit', 'units'));
  }
  return { text: parts.length ? parts.join(' · ') : DASH, warnings };
}
