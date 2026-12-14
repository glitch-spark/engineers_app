import { useEffect, useState, type ReactNode } from 'react';
import type { WeekPlan } from '../../api/endpoints';
import { dayLabel } from '../../lib/week';
import { assignedTargets, effectiveTargets, evenSplit, evenSplitRest, leftToPlan, weekDates } from '../../lib/weekSplit';
import { useAsyncAction } from '../../lib/useAsyncAction';
import Button from '../Button';
import Spinner from '../Spinner';

const fmt = (n: number) => n.toLocaleString('en-US');
// No spinner arrows on the number field (they eat the width and nudge the value on scroll).
export const NUMBER_FIELD = 'w-24 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
// Below md the table drops its table layout: each row is a stacked card whose cells carry their own (real) label.
const CELL = 'px-3 py-2 text-right tabular-nums max-md:flex max-md:items-center max-md:justify-between max-md:px-4 max-md:py-1.5';
const LABEL = 'hidden text-xs font-medium text-zinc-500 max-md:inline dark:text-zinc-400';
const Label = ({ children }: { children: string }) => <span className={LABEL}>{children}</span>;

/** The Mon-Fri / Saturday counter chip: the arithmetic comes from `leftToPlan`, so a posted day agrees with its row. */
function Chip({ left, label }: { left: number; label: string }) {
  if (left === 0) return <span className="badge-success">{label} all planned</span>;
  if (left > 0) return <span className="badge-warning">{fmt(left)} {label} left to plan</span>;
  return <span role="alert" className="badge-danger">{fmt(-left)} {label} over the goal</span>;
}

interface Props {
  week: WeekPlan;
  today: string;
  readOnly: boolean;
  /** Only the days the person typed; an unplanned day stays out (the server reads its absence as "not planned"). */
  onSaveSplit: (dayBids: Record<string, number>) => Promise<void>;
  onOpenDay: (date: string) => void;
}

/** One table to plan the week's days (bids per day) and track them (done, interviews, to-dos, daily update). */
export default function WeekTable({ week, today, readOnly, onSaveSplit, onOpenDay }: Props) {
  const stored = week.dayBids ?? {};
  const targets = effectiveTargets(week);
  const left = leftToPlan(week);
  const dates = weekDates(week.weekStart);
  const even = evenSplit(week.goal, week.satGoal, week.weekStart);
  const assigned = assignedTargets(week);
  // Typed but unsaved text per date; dropped when the stored plan changes.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const storedKey = JSON.stringify(stored); // content, not identity: a revalidation must not wipe typing
  useEffect(() => setDrafts({}), [storedKey]);
  // A failed save keeps the typed text so the person can retry; drafts clear when the stored plan changes.
  const { run, pending } = useAsyncAction(onSaveSplit, { error: 'Could not save your plan. Try again.' });

  const storedText = (d: string) => (stored[d] == null ? '' : String(stored[d]));
  const commit = (date: string) => {
    const text = drafts[date];
    if (text === undefined || text === storedText(date)) return;
    const next = { ...stored };
    if (text.trim() === '') delete next[date];
    else {
      const n = Number(text);
      if (!Number.isFinite(n)) return;
      next[date] = Math.max(0, Math.round(n));
    }
    void run(next);
  };

  const planned = dates.reduce((a, d) => a + assigned[d], 0);
  const hasGoal = week.goal.bidsSelf > 0;

  return (
    <div className="space-y-3" aria-busy={pending || undefined}>
      <div className="table-wrap" role="region" aria-label="Week plan and progress, scrolls sideways" tabIndex={0}>
        <table aria-label="Week plan and progress" className="w-full text-sm max-md:block">
          <thead className="max-md:hidden">
            <tr className="table-head">
              <th scope="col" className="px-3 py-2 font-medium">Day</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Bids planned</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Bids done</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Interviews</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">To-dos</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Daily update</th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {dates.map((date) => {
              const sum = week.days.find((x) => x.date === date);
              const done = sum?.done;
              const posted = !!sum?.submitted;
              const isToday = date === today;
              const label = dayLabel(date);
              const status: ReactNode = isToday && !readOnly ? (
                <Button size="sm" onClick={() => onOpenDay(date)}>{sum?.logged || posted ? 'Edit update' : 'Write update'}</Button>
              ) : posted ? <span className="badge-success">Posted</span> : sum?.logged ? <span className="badge-neutral">Draft</span> : <span className="text-muted">–</span>;
              return (
                <tr key={date} className={`table-row max-md:block ${isToday ? 'bg-sky-50/60 dark:bg-sky-950/30' : ''}`}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-body max-md:block max-md:px-4 max-md:pb-0 max-md:pt-3">
                    <button type="button" className="link font-medium" onClick={() => onOpenDay(date)}>{label}</button>
                    {isToday && <span className="ml-2 text-xs font-normal text-sky-700 dark:text-sky-300">today</span>}
                  </th>
                  <td className={CELL}>
                    {posted ? (
                      <span><Label>Bids planned </Label>{fmt(targets[date])}<span className="ml-1 text-xs text-muted">posted</span></span>
                    ) : readOnly ? (
                      <span><Label>Bids planned </Label>{stored[date] == null ? '–' : fmt(stored[date])}</span>
                    ) : (
                      <>
                      <Label>Bids planned</Label>
                      <input
                        type="number" inputMode="numeric" min={0} step={1}
                        aria-label={`Bids planned for ${label}`}
                        className={`input ${NUMBER_FIELD}`}
                        value={drafts[date] ?? storedText(date)}
                        placeholder={hasGoal ? String(even[date]) : undefined}
                        readOnly={pending} aria-disabled={pending || undefined}
                        onChange={(e) => setDrafts({ ...drafts, [date]: e.target.value })}
                        onWheel={(e) => e.currentTarget.blur()}
                        onBlur={() => commit(date)}
                      />
                      </>
                    )}
                  </td>
                  <td className={CELL}><Label>Bids done</Label>{fmt(done?.bidsSelf ?? 0)}</td>
                  <td className={CELL}><Label>Interviews</Label>{fmt(done?.interviewsSelf ?? 0)}</td>
                  <td className={CELL}><Label>To-dos</Label>{sum && sum.itemsTotal > 0 ? `${sum.itemsDone}/${sum.itemsTotal}` : '–'}</td>
                  <td className={CELL}><Label>Daily update</Label>{status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="tabular-nums text-body">Planned {fmt(planned)}{hasGoal && ` of ${fmt(week.goal.bidsSelf)}`} bids</span>
        {hasGoal && <Chip left={left.weekday} label="Mon–Fri bids" />}
        {hasGoal && <Chip left={left.saturday} label="Saturday bids" />}
        {pending && <span role="status" className="inline-flex items-center gap-1.5 text-muted"><Spinner size="xs" /> Saving…</span>}
        {!readOnly && (
          <Button variant="outline" size="sm" className="ml-auto" busy={pending} busyLabel="Saving…" onClick={() => void run({ ...stored, ...evenSplitRest(week) })}>
            Split evenly
          </Button>
        )}
      </div>
    </div>
  );
}
