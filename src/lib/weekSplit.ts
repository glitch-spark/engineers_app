/** Week split arithmetic: the admin sets the week's numbers, the person splits them over Mon-Sat.
 *  Pure. Never derives a posted day's target locally: it reads the server's frozen `days[].goal`.
 *  Value imports carry `.ts` so Node's test runner loads this file as is (tests/weekSplit.test.mjs).
 */
import type { Counts, SatGoal, WeekPlan } from '../api/endpoints';
import { addDays, dateParam } from './reportWeek.ts';

type Split = Record<string, number>;
type Totals = { weekday: number; saturday: number };

/** The six Mon-Sat ISO dates of the week starting `weekStart`. */
export function weekDates(weekStart: string): string[] {
  const [y, m, d] = weekStart.split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  return Array.from({ length: 6 }, (_, n) => dateParam(addDays(monday, n)));
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Mon-Fri and Saturday totals of a split; missing days count 0. */
function plannedTotals(dayBids: Split, weekStart: string): Totals {
  const v = weekDates(weekStart).map((d) => dayBids[d] ?? 0);
  return { weekday: sum(v.slice(0, 5)), saturday: v[5] };
}

/** The week goal's Mon-Fri / Saturday totals. A null Saturday is the even Mon-Sat split, never 0. */
export function goalTotals(goal: Pick<Counts, 'bidsSelf'>, satGoal?: SatGoal | null) {
  const sat = satGoal?.bidsSelf;
  // Clamped into [0, total] like the server, so the days never sum to more than the goal.
  const saturday = Math.max(0, Math.min(sat ?? Math.ceil(goal.bidsSelf / 6), goal.bidsSelf));
  return { weekday: goal.bidsSelf - saturday, saturday, week: goal.bidsSelf, evenSat: sat == null };
}

/** Mon-Fri share the weekday total (remainder on Friday); Saturday gets its own total. */
export function evenSplit(goal: Pick<Counts, 'bidsSelf'>, satGoal: SatGoal | null | undefined, weekStart: string): Split {
  const t = goalTotals(goal, satGoal);
  const weekday = t.weekday;
  const share = Math.floor(weekday / 5);
  const out: Split = {};
  weekDates(weekStart).forEach((d, i) => {
    out[d] = i < 4 ? share : i === 4 ? weekday - 4 * share : t.saturday;
  });
  return out;
}

/** Per date: a posted day's frozen target, else its stored split, else its even share.
 *  An empty `dayBids` is the even split; once the person has planned any day, an unplanned day is 0.
 */
export function effectiveTargets(week: WeekPlan): Split {
  const bids = week.dayBids ?? {}; // missing from an older server
  const even = Object.keys(bids).length === 0 ? evenSplit(week.goal, week.satGoal, week.weekStart) : null;
  const out: Split = {};
  for (const d of weekDates(week.weekStart)) {
    const posted = week.days.find((x) => x.date === d && x.submitted);
    out[d] = posted ? posted.goal.bidsSelf : bids[d] ?? even?.[d] ?? 0;
  }
  return out;
}

/** What the person has actually assigned: a posted day's frozen target plus explicit `dayBids`; no even-share fallback. */
export function assignedTargets(week: WeekPlan): Split {
  const bids = week.dayBids ?? {};
  const out: Split = {};
  for (const d of weekDates(week.weekStart)) {
    const posted = week.days.find((x) => x.date === d && x.submitted);
    out[d] = posted ? posted.goal.bidsSelf : bids[d] ?? 0;
  }
  return out;
}

/** Even split of what posted days leave over: unposted days only (posted dates are left out of the result).
 *  Mon-Fri share the weekday total minus posted weekdays' frozen targets, remainder on the last unposted weekday;
 *  Saturday, when unposted, gets its own total.
 */
export function evenSplitRest(week: WeekPlan): Split {
  const t = goalTotals(week.goal, week.satGoal);
  const frozen = effectiveTargets(week);
  const posted = (d: string) => week.days.some((x) => x.date === d && x.submitted);
  const dates = weekDates(week.weekStart);
  const open = dates.slice(0, 5).filter((d) => !posted(d));
  const rest = Math.max(0, t.weekday - dates.slice(0, 5).filter(posted).reduce((a, d) => a + frozen[d], 0));
  const share = open.length ? Math.floor(rest / open.length) : 0;
  const out: Split = {};
  open.forEach((d, i) => { out[d] = i < open.length - 1 ? share : rest - (open.length - 1) * share; });
  if (!posted(dates[5])) out[dates[5]] = t.saturday;
  return out;
}

/** Goal minus the assigned split: positive = left to plan, negative = over the goal. */
export function leftToPlan(week: WeekPlan): Totals {
  const g = goalTotals(week.goal, week.satGoal);
  const p = plannedTotals(assignedTargets(week), week.weekStart);
  return { weekday: g.weekday - p.weekday, saturday: g.saturday - p.saturday };
}

/** Share of the planned week due by the end of `today`, counting posted days at their frozen target.
 *  null when the person has planned nothing, so the caller falls back to elapsed days / 6; 0 is a real share (nothing due yet).
 */
export function paceShare(week: WeekPlan, today: string): number | null {
  if (Object.keys(week.dayBids ?? {}).length === 0 && !week.days.some((d) => d.submitted)) return null;
  const t = effectiveTargets(week);
  const dates = weekDates(week.weekStart);
  const total = sum(dates.map((d) => t[d]));
  if (total <= 0) return null;
  return sum(dates.filter((d) => d <= today).map((d) => t[d])) / total;
}
