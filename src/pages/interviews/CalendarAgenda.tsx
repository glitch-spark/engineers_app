import { Plus, XCircle } from 'lucide-react';
import type { InterviewRoundRow } from '../../api/endpoints';
import { sameDay } from '../../lib/calendarLayout';
import { eventClass, eventDetail, eventStatusSuffix, isRejected, localDateKey, timeText, type RoundEvent } from './calendarShared';

/** Phone layout: rounds listed day by day. The week shows every day; a month (`onlyDaysWithRounds`) only the days that
 *  have rounds, in the month shown. */
export default function CalendarAgenda({
  days,
  events,
  onOpen,
  onNew,
  onlyDaysWithRounds = false,
  month,
}: {
  days: Date[];
  events: RoundEvent[];
  onOpen: (row: InterviewRoundRow) => void;
  onNew: (date: string, time?: string) => void;
  onlyDaysWithRounds?: boolean;
  /** The month being shown (0–11): days of the grid outside it are left out. */
  month?: number;
}) {
  const shown = days
    .filter((d) => month === undefined || d.getMonth() === month)
    .map((d) => ({ d, dayEvents: events.filter((e) => sameDay(e.start, d)).toSorted((a, b) => a.start.getTime() - b.start.getTime()) }))
    .filter(({ dayEvents }) => !onlyDaysWithRounds || dayEvents.length > 0);

  if (shown.length === 0) {
    return <p className="panel p-4 text-center text-sm text-muted">No rounds this month.</p>;
  }
  return (
    <ol className="space-y-3">
      {shown.map(({ d, dayEvents }) => {
        const key = localDateKey(d);
        return (
          <li key={key} className="panel p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium">{d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
              <button type="button" className="btn-icon" onClick={() => onNew(key)}
                aria-label={`New interview on ${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`}>
                <Plus size={14} aria-hidden />
              </button>
            </div>
            {dayEvents.length === 0 ? (
              <p className="text-xs text-muted">No rounds</p>
            ) : (
              <ul className="space-y-1">
                {dayEvents.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => onOpen(e.row)}
                      className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-sm ${eventClass(e)}`}>
                      <span className="w-16 shrink-0 tabular-nums">{e.allDay ? 'All day' : timeText(e.start)}</span>
                      {isRejected(e.row) && <XCircle size={14} className="shrink-0" aria-hidden />}
                      <span className="min-w-0 truncate">{e.row.companyName || 'Interview'} · {eventDetail(e)}{eventStatusSuffix(e)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
