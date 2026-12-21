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

/** The admin's four weekly goals, in the order every table and list shows them. */
export type GoalField = 'weekday' | 'sat' | 'bidder' | 'interviews';
export const GOAL_COLS: { field: GoalField; label: string }[] = [
  { field: 'weekday', label: 'Bids Mon to Fri' },
  { field: 'sat', label: 'Bids Saturday' },
  { field: 'bidder', label: 'Bidder bids' },
  { field: 'interviews', label: 'Interviews' },
];

/** Interviews count whoever takes them, the person or a caller, in goals and results alike (as the server's day target). */
export const interviewsOf = (c: Pick<Counts, 'interviewsSelf' | 'interviewsCaller'>) => c.interviewsSelf + c.interviewsCaller;

/** The four goals of a week; 0 = no goal. */
export function weekGoals({ goal, satGoal }: { goal: Counts; satGoal?: SatGoal | null }): Record<GoalField, number> {
  const bids = goalTotals(goal, satGoal);
  return { weekday: bids.weekday, sat: bids.saturday, bidder: goal.bidsBidder, interviews: interviewsOf(goal) };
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

/** The Mon-Sat days whose planned bids can still change: `today` and later, until the day's standup is posted. */
export function openDays(week: WeekPlan, today: string): string[] {
  return weekDates(week.weekStart).filter((d) => d >= today && !week.days.some((x) => x.date === d && x.submitted));
}

/** Even split of what the other days leave over, over the open days. Past and posted days count at what was assigned
 *  (`assignedTargets`), so splitting again changes nothing. Mon-Fri share what is left of the weekday total, the
 *  remainder one each from the first open day; Saturday, when open, gets its own total.
 *  A past Mon-Fri day with no plan and no posted standup comes back as an explicit 0: the server gives a day missing
 *  from `dayBids` its even share, and would freeze that when the missed standup is written. Other past days and
 *  posted days are left out.
 */
export function evenSplitRest(week: WeekPlan, today: string): Split {
  const t = goalTotals(week.goal, week.satGoal);
  const assigned = assignedTargets(week);
  const days = openDays(week, today);
  const dates = weekDates(week.weekStart);
  const [weekdays, saturday] = [dates.slice(0, 5), dates[5]];
  const open = weekdays.filter((d) => days.includes(d));
  const rest = Math.max(0, t.weekday - sum(weekdays.filter((d) => !open.includes(d)).map((d) => assigned[d])));
  const out: Split = {};
  open.forEach((d, i) => { out[d] = Math.floor(rest / open.length) + (i < rest % open.length ? 1 : 0); });
  for (const d of weekdays) {
    if (d < today && week.dayBids?.[d] == null && !week.days.some((x) => x.date === d && x.submitted)) out[d] = 0;
  }
  if (days.includes(saturday)) out[saturday] = t.saturday;
  return out;
}

/** Goal minus the assigned split: positive = left to plan, negative = over the goal. */
export function leftToPlan(week: WeekPlan): Totals {
  const g = goalTotals(week.goal, week.satGoal);
  const p = plannedTotals(assignedTargets(week), week.weekStart);
  return { weekday: g.weekday - p.weekday, saturday: g.saturday - p.saturday };
}
