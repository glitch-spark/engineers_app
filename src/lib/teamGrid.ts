import type { SatGoal } from '../api/endpoints';
import { SELF_REGIONS, type SelfRegionField } from './reportWeek';

export type BidKey = 'bidsSelf' | 'bidsBidder';
export type HasBids = { goal: { bidsSelf: number; bidsBidder: number }; satGoal?: SatGoal | null };

/**
 * A bid target as typed: per Mon–Fri day plus Saturday's extra (bidder bids: Mon–Fri only). Stored as the week's total
 * (daily × 5 + Saturday) with Saturday's number in `satGoal`. `even`: an older self-bids plan with no Saturday number, split
 * evenly over Mon–Sat (Saturday gets a daily share). Bidder bids: total / 5, never a Saturday.
 */
export function bidsPlan(p: HasBids, k: BidKey): { daily: number; sat: number; even: boolean; total: number } {
  const total = p.goal[k];
  if (k === 'bidsBidder') return { daily: Math.ceil(total / 5), sat: 0, even: false, total }; // Mon–Fri only
  const sat = p.satGoal?.[k];
  if (sat == null) {
    const d = Math.ceil(total / 6);
    return { daily: d, sat: total ? d : 0, even: total > 0, total };
  }
  return { daily: Math.ceil(Math.max(total - sat, 0) / 5), sat, even: false, total };
}

/** Python's round(): halves to the even number, so a share here matches the server's (`plan_auto._sat_shares`). */
const roundHalfEven = (x: number): number => {
  const f = Math.floor(x);
  const d = x - f;
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
};

/** A location's Mon–Fri day target from its week amount, as the server works it out: Saturday takes the location's
 *  share of the self Saturday number (even split over Mon–Sat when there is none). */
export function regionPerDay(week: number, p: HasBids): number {
  const total = p.goal.bidsSelf;
  const sat = p.satGoal?.bidsSelf;
  if (sat == null) return Math.ceil(week / 6);
  const satR = total ? roundHalfEven((week * sat) / total) : 0;
  return Math.ceil(Math.max(week - Math.min(satR, week), 0) / 5);
}

/**
 * The week amounts for self bids typed per day by location (user, 2026-11-30: the grid's unit). Each is the week
 * total in the proportion of the day: `round(T * d / D)`. When the days add up to the daily total exactly, one location
 * (in US / EU / LATAM order, the last that stays as typed) takes the rest, so the week adds up exactly too. No self
 * total: all 0.
 */
export function regionWeeks(perDay: Partial<Record<SelfRegionField, number>>, p: HasBids): Record<SelfRegionField, number> {
  const total = p.goal.bidsSelf;
  const daily = bidsPlan(p, 'bidsSelf').daily;
  const out = { bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0 };
  if (!daily) return out;
  const typed = SELF_REGIONS.filter((r) => (perDay[r.field] ?? 0) > 0).map((r) => r.field);
  for (const f of typed) out[f] = Math.round((total * perDay[f]!) / daily);
  if (typed.length && typed.reduce((s, f) => s + perDay[f]!, 0) === daily) {
    // The rest of the week goes to a location whose day it leaves as typed (the last one that can take it; a unit
    // more can tip one over a Saturday share).
    const rounded = { ...out };
    const fill = (f: SelfRegionField) => ({ ...rounded, [f]: total - typed.filter((g) => g !== f).reduce((s, g) => s + rounded[g], 0) });
    const asTyped = (w: Record<SelfRegionField, number>) => typed.every((f) => regionPerDay(w[f], p) === perDay[f]);
    return typed.map(fill).findLast(asTyped) ?? fill(typed[typed.length - 1]);
  }
  return out;
}
