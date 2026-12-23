import type { ReactNode } from 'react';
import type { WeekPlan } from '../../api/endpoints';
import Metric from './Metric';
import { GOAL_COLS, interviewsOf, weekDates, weekGoals, type GoalField } from '../../lib/weekSplit';

/** The admin's four goals for the week, read-only: how far along the person is on each. */
export default function WeekGoalStrip({ week, today, children }: { week: WeekPlan; today: string; children?: ReactNode }) {
  const goals = weekGoals(week);
  const dates = weekDates(week.weekStart);
  const bidsOn = (date: string) => week.days.find((d) => d.date === date)?.done.bidsSelf ?? 0;
  const sum = (ds: string[], of: (d: string) => number) => ds.reduce((n, d) => n + of(d), 0);
  const [friday, saturday] = dates.slice(4);
  const done: Record<GoalField, number> = {
    weekday: sum(dates.slice(0, 5), bidsOn),
    sat: bidsOn(saturday),
    bidder: week.done.bidsBidder,
    interviews: interviewsOf(week.done),
  };

  /** Closed once its days are over (Mon-Fri bids after Friday, the rest after Saturday); future before its first day. */
  const closed = (field: GoalField) => today > (field === 'weekday' ? friday : saturday);
  const future = (field: GoalField) => today < (field === 'weekday' ? dates[0] : field === 'sat' ? saturday : '');
  // Work done without a goal still shows.
  const empty = GOAL_COLS.every(({ field }) => !goals[field] && !done[field]);

  return (
    <section className="panel p-4" aria-labelledby="week-goal-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="week-goal-title" className="card-title">Weekly goals</h2>
        <span className="text-xs text-muted">Set by your admin</span>
      </div>
      {empty ? (
        <p className="mt-3 text-sm text-muted">No goal for this week yet. Your admin sets it.</p>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
          {GOAL_COLS.map(({ field, label }) => (
            <li key={field} className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950/60">
              <Metric label={label} done={done[field]} target={goals[field]} closed={closed(field)} future={future(field)} />
              {!goals[field] && <p className="mt-1 text-xs text-muted">No goal set</p>}
            </li>
          ))}
        </ul>
      )}
      {children && <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">{children}</div>}
    </section>
  );
}
