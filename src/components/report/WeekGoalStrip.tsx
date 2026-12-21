import type { WeekPlan } from '../../api/endpoints';
import { effectiveTargets, GOAL_COLS, interviewsOf, weekDates, weekGoals, type GoalField } from '../../lib/weekSplit';

const fmt = (n: number) => n.toLocaleString('en-US');

/** The admin's four goals for the week, read-only: how far along the person is on each. */
export default function WeekGoalStrip({ week, today }: { week: WeekPlan; today: string }) {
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
  const targets = effectiveTargets(week);
  // What the person's plan (the even split until they plan) asks for Mon-Fri by the end of today.
  const planned = sum(dates.slice(0, 5).filter((d) => d <= today), (d) => targets[d]);

  /** Only Mon-Fri bids have a plan per day to be behind; `low` = worth a warning. */
  const verdict = (field: GoalField): { text: string; low?: boolean } => {
    const left = goals[field] - done[field];
    if (left <= 0) return { text: 'Goal reached' };
    if (today > (field === 'weekday' ? friday : saturday)) return { text: `${fmt(left)} short of goal`, low: true };
    if (field !== 'weekday' || planned === 0) return { text: `${fmt(left)} to go` };
    const gap = done.weekday - planned;
    if (gap < 0) return { text: `${fmt(-gap)} behind plan`, low: true };
    return { text: gap > 0 ? `${fmt(gap)} ahead of plan` : 'On plan' };
  };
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
        <ul className="mt-2 divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          {GOAL_COLS.map(({ field, label }) => {
            const [goal, n] = [goals[field], done[field]];
            const { text, low } = goal ? verdict(field) : { text: 'No goal set' };
            return (
              <li key={field} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[8.5rem_minmax(0,1fr)_7.5rem_9.5rem]">
                <span className="font-medium text-strong">{label}</span>
                {goal > 0 ? (
                  <div
                    className="col-span-2 row-start-2 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 sm:col-span-1 sm:row-start-auto"
                    role="progressbar"
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={goal}
                    aria-valuenow={Math.min(n, goal)}
                    aria-valuetext={`${fmt(n)} of ${fmt(goal)}`}
                  >
                    <div
                      className={`h-full rounded-full ${n >= goal ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-sky-600 dark:bg-sky-500'}`}
                      style={{ width: `${Math.min(100, (n / goal) * 100)}%` }}
                    />
                  </div>
                ) : <span className="hidden sm:block" />}
                <span className="whitespace-nowrap text-right tabular-nums text-muted">
                  <span className="font-medium text-strong">{fmt(n)}</span>{goal > 0 && ` / ${fmt(goal)}`}
                </span>
                <span className={`col-span-2 text-xs tabular-nums sm:col-span-1 sm:text-right ${low ? 'text-amber-700 dark:text-amber-300' : 'text-muted'}`}>{text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
