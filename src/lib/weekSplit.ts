/** Week goal arithmetic: the admin sets the week's numbers. Pure.
 *  Value imports carry `.ts` so Node's test runner loads this file as is (tests/weekSplit.test.mjs).
 */
import type { Counts, SatGoal } from '../api/endpoints';
import { addDays, dateParam } from './reportWeek.ts';

/** The six Mon-Sat ISO dates of the week starting `weekStart`. */
export function weekDates(weekStart: string): string[] {
  const [y, m, d] = weekStart.split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  return Array.from({ length: 6 }, (_, n) => dateParam(addDays(monday, n)));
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
