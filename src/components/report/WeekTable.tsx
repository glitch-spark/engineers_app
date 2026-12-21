import type { WeekPlan } from '../../api/endpoints';
import { standupStatus, STATUS_LABEL, type StandupClock } from '../../lib/standup';
import { dayLabel } from '../../lib/week';
import { assignedTargets, evenSplitRest, interviewsOf, leftToPlan, openDays, weekDates } from '../../lib/weekSplit';
import Button from '../Button';

const fmt = (n: number) => n.toLocaleString('en-US');
// No spinner arrows on the number field (they eat the width and nudge the value on scroll).
export const NUMBER_FIELD = 'w-24 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
// Below md the table drops its table layout: each row is a stacked card whose cells carry their own (real) label.
const CELL = 'px-3 py-2 text-right tabular-nums max-md:flex max-md:items-center max-md:justify-between max-md:px-4 max-md:py-1.5';
const LABEL = 'hidden text-xs font-medium text-zinc-500 max-md:inline dark:text-zinc-400';
const Label = ({ children }: { children: string }) => <span className={LABEL}>{children}</span>;

/** Typed bids as a whole number; null when the text is empty or anything else. */
export const wholeBids = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text) : null);
/** The id of a day's planned bids input. */
export const bidsInputId = (date: string) => `week-bids-${date}`;

/** The Mon-Fri / Saturday counter chip. Over the goal is allowed, so it only informs. */
function Chip({ left, label }: { left: number; label: string }) {
  if (left === 0) return <span className="badge-success">{label} all planned</span>;
  if (left > 0) return <span className="badge-warning">{fmt(left)} {label} left to plan</span>;
  return <span className="badge-info">{fmt(-left)} {label} over the goal</span>;
}

/** The day's standup: what is left to write is an action (own week only), what was posted opens to read. */
function Standup({ date, submitted, late, clock, readOnly, onOpenDay }: {
  date: string; submitted: boolean; late: boolean; clock: StandupClock; readOnly: boolean; onOpenDay: (date: string) => void;
}) {
  const status = standupStatus({ date, submitted, late }, clock);
  const open = (text: string) => ({ 'aria-label': `${text}: ${dayLabel(date)}`, onClick: () => onOpenDay(date), children: text });
  if (submitted) return <button type="button" className="link font-medium" {...open(STATUS_LABEL[status])} />;
  if (status === 'due' && !readOnly) return <Button size="sm" {...open('Write standup')} />;
  if (status === 'missed' && !readOnly) return <button type="button" className="link font-medium" {...open('Missed, write it now')} />;
  return <span className={status === 'missed' ? 'badge-warning' : status === 'due' ? 'badge-info' : 'badge-neutral'}>{STATUS_LABEL[status]}</span>;
}

/** The week by day: planned bids (inputs for the open days), what was done, and the standup. */
export default function WeekTable({ week, clock, readOnly, bids, onBids, errors = {}, onOpenDay }: {
  week: WeekPlan;
  clock: StandupClock;
  readOnly: boolean;
  /** Planned bids per date as text, typed or stored; a day without any is absent or "". Used instead of `week.dayBids`. */
  bids: Record<string, string>;
  /** Only the dates that changed. */
  onBids: (changed: Record<string, string>) => void;
  /** A message per date, shown at its input. */
  errors?: Record<string, string>;
  onOpenDay: (date: string) => void;
}) {
  const dates = weekDates(week.weekStart);
  const planned = Object.fromEntries(dates.flatMap((d) => {
    const n = wholeBids(bids[d] ?? '');
    return n === null ? [] : [[d, n]];
  }));
  const plan = { ...week, dayBids: planned };
  const assigned = assignedTargets(plan);
  const left = leftToPlan(plan);
  const even = evenSplitRest(plan, clock.today); // what "Split evenly" fills in; also the hint of an unplanned open day
  const open = readOnly ? [] : openDays(week, clock.today);
  const hasGoal = week.goal.bidsSelf > 0;
  // A Sunday comes only with an entry of its own; it has no plan and no standup.
  const rows = [...dates, ...week.days.map((x) => x.date).filter((d) => !dates.includes(d))];
  const total = (of: (d: string) => number) => fmt(rows.reduce((n, d) => n + of(d), 0));
  const doneOn = (d: string) => week.days.find((x) => x.date === d)?.done;
  const bidsDone = (d: string) => doneOn(d)?.bidsSelf ?? 0;
  const interviews = (d: string) => { const done = doneOn(d); return done ? interviewsOf(done) : 0; };

  const split = () => onBids(Object.fromEntries(Object.entries(even).map(([d, n]) => [d, String(n)])));

  return (
    <section className="space-y-3" aria-labelledby="week-days-title">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 id="week-days-title" className="section-title">{readOnly ? 'Bids by day' : 'My bids by day'}</h2>
        {hasGoal && open.length > 0 && <Button variant="outline" size="sm" onClick={split}>Split evenly</Button>}
      </div>
      <div className="table-wrap" role="region" aria-label="Week plan and progress, scrolls sideways" tabIndex={0}>
        <table aria-label="Week plan and progress" className="w-full text-sm max-md:block">
          <thead className="max-md:hidden">
            <tr className="table-head">
              <th scope="col" className="px-3 py-2 font-medium">Day</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Bids planned</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Bids done</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Interviews</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Standup</th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {rows.map((date) => {
              const day = week.days.find((x) => x.date === date);
              const posted = !!day?.submitted;
              const isToday = date === clock.today;
              const label = dayLabel(date);
              const error = errors[date];
              const errorId = `${bidsInputId(date)}-error`;
              const workingDay = dates.includes(date);
              return (
                <tr key={date} className={`table-row max-md:block ${isToday ? 'bg-sky-50/60 dark:bg-sky-950/30' : ''}`}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-body max-md:block max-md:px-4 max-md:pb-0 max-md:pt-3">
                    <button type="button" className="link font-medium" onClick={() => onOpenDay(date)}>{label}</button>
                    {isToday && <span className="ml-2 text-xs font-normal text-sky-700 dark:text-sky-300">today</span>}
                  </th>
                  <td className={CELL}>
                    <Label>Bids planned</Label>
                    {open.includes(date) ? (
                      <div>
                        {/* Text, not a number field: that one reports "1.5e" as empty, which would clear the day. */}
                        <input
                          id={bidsInputId(date)}
                          type="text" inputMode="numeric" autoComplete="off"
                          aria-label={`Bids planned for ${label}`}
                          aria-invalid={!!error}
                          aria-describedby={error ? errorId : undefined}
                          className={`input ${NUMBER_FIELD} ${error ? 'border-red-500 dark:border-red-400' : ''}`}
                          value={bids[date] ?? ''}
                          placeholder={hasGoal ? String(even[date]) : undefined}
                          onChange={(e) => onBids({ [date]: e.target.value })}
                        />
                        {error && <p id={errorId} role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">{error}</p>}
                      </div>
                    ) : posted && workingDay ? (
                      <span>{fmt(assigned[date])}<span className="ml-1 text-xs text-muted">posted</span></span>
                    ) : planned[date] == null ? '–' : fmt(planned[date])}
                  </td>
                  <td className={CELL}><Label>Bids done</Label>{fmt(bidsDone(date))}</td>
                  <td className={CELL}><Label>Interviews</Label>{fmt(interviews(date))}</td>
                  <td className={CELL}>
                    <Label>Standup</Label>
                    {workingDay ? (
                      <Standup date={date} submitted={posted} late={!!day?.late} clock={clock} readOnly={readOnly} onOpenDay={onOpenDay} />
                    ) : <span className="text-muted">–</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="max-md:block">
            <tr className="border-t border-zinc-200 font-medium text-strong max-md:block dark:border-zinc-800">
              <th scope="row" className="px-3 py-2 text-left font-medium max-md:block max-md:px-4 max-md:pb-0 max-md:pt-3">Week</th>
              <td className={CELL}><Label>Bids planned</Label>{total((d) => assigned[d] ?? 0)}</td>
              <td className={CELL}><Label>Bids done</Label>{total(bidsDone)}</td>
              <td className={CELL}><Label>Interviews</Label>{total(interviews)}</td>
              <td className="max-md:hidden" />
            </tr>
          </tfoot>
        </table>
      </div>
      {hasGoal && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <Chip left={left.weekday} label="Mon to Fri bids" />
          <Chip left={left.saturday} label="Saturday bids" />
        </div>
      )}
    </section>
  );
}
