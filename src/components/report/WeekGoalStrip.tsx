import type { WeekPlan } from '../../api/endpoints';
import { goalTotals, paceShare, weekDates } from '../../lib/weekSplit';

const fmt = (n: number) => n.toLocaleString('en-US');

/** The week's goal, read-only for the person: how far along they are and whether that is on pace. */
export default function WeekGoalStrip({ week, today }: { week: WeekPlan; today: string }) {
  const bids = goalTotals(week.goal, week.satGoal);
  // paceShare is null until the person has planned: fall back to elapsed days / 6.
  const share = paceShare(week, today) ?? weekDates(week.weekStart).filter((d) => d <= today).length / 6;
  const rows = [
    { label: 'Bids', goal: week.goal.bidsSelf, done: week.done.bidsSelf, sub: week.goal.bidsSelf > 0 ? `${fmt(bids.weekday)} Mon–Fri + ${fmt(bids.saturday)} Saturday` : null },
    { label: 'Interviews', goal: week.goal.interviewsSelf, done: week.done.interviewsSelf, sub: null },
  ].filter((r) => r.goal > 0 || r.done > 0); // never hide work the person did

  return (
    <section className="panel p-4" aria-labelledby="week-goal-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="week-goal-title" className="card-title">The week's goal</h2>
        <span className="badge-neutral">Set by admin</span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No goal for this week yet. Your admin sets the week's bids and interviews.</p>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {rows.map((r) => {
            if (r.goal === 0) {
              return (
                <div key={r.label} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-muted">{r.label}</span>
                    <span className="text-xs font-medium text-muted">No goal set</span>
                  </div>
                  <div className="mt-0.5 text-2xl font-semibold tabular-nums text-strong">{fmt(r.done)}</div>
                </div>
              );
            }
            const expected = Math.round(r.goal * share);
            const behind = r.done < expected;
            const verdict =
              r.done >= r.goal ? 'Done'
              : expected === 0 ? `${fmt(r.goal - r.done)} to go`
              : behind ? `${fmt(expected - r.done)} behind`
              : 'On pace';
            return (
              <div key={r.label} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-muted">{r.label}</span>
                  <span className={`text-xs font-medium tabular-nums ${behind ? 'text-amber-700 dark:text-amber-300' : 'text-muted'}`}>{verdict}</span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-2xl font-semibold tabular-nums text-strong">{fmt(r.done)}</span>
                  <span className="text-sm tabular-nums text-muted">/ {fmt(r.goal)}</span>
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
                  role="progressbar"
                  aria-label={r.label}
                  aria-valuemin={0}
                  aria-valuemax={r.goal}
                  aria-valuenow={Math.min(r.done, r.goal)}
                  aria-valuetext={`${fmt(r.done)} of ${fmt(r.goal)}`}
                >
                  <div className="h-full rounded-full bg-sky-500 dark:bg-sky-400" style={{ width: `${Math.min(100, (r.done / r.goal) * 100)}%` }} />
                </div>
                {r.sub && <div className="mt-1 text-xs tabular-nums text-muted">{r.sub}</div>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
