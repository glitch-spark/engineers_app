import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PhoneCall, Plus, XCircle } from 'lucide-react';
import type { InterviewRoundRow } from '../../api/endpoints';
import { layoutDayEvents, sameDay } from '../../lib/calendarLayout';
import {
  eventClass, eventDetail, eventLabel, eventStatusSuffix, isRejected, localDateKey, timeText, type RoundEvent,
} from './calendarShared';
import { toWall } from '../../lib/interviewTimezone';

const SLOT_PX = 24; // one 30-minute row
const HOUR_PX = SLOT_PX * 2;
// The grid always spans the whole day and opens scrolled to this hour.
const HOURS = { start: 0, end: 24 };
const SCROLL_TO_HOUR = 7;
// Room above that hour's line, so its label (centred on the line) isn't cut by the sticky day headers.
const LABEL_ROOM_PX = 10;

function hourLabel(h: number): string {
  const d = new Date(2000, 0, 1, h);
  return d.toLocaleTimeString('en-US', { hour: 'numeric' });
}

/** Mon–Sun 24-hour time grid; overlapping rounds sit side by side. */
export default function CalendarWeek({
  days,
  events,
  tz,
  onOpen,
  onNew,
}: {
  days: Date[];
  events: RoundEvent[];
  /** Zone the grid is drawn in; `now` is that zone's wall clock. */
  tz: string;
  onOpen: (row: InterviewRoundRow) => void;
  onNew: (date: string, time?: string) => void;
}) {
  const [now, setNow] = useState(() => toWall(new Date(), tz));
  useEffect(() => {
    setNow(toWall(new Date(), tz));
    const t = window.setInterval(() => setNow(toWall(new Date(), tz)), 60_000);
    return () => window.clearInterval(t);
  }, [tz]);
  const hours = HOURS;
  const slots = (hours.end - hours.start) * 2;
  const height = slots * SLOT_PX;
  const hasAllDay = events.some((e) => e.allDay);

  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Open at 7 AM, just below the sticky day headers, with its "7 AM" label in full.
  useLayoutEffect(() => {
    const box = scrollRef.current;
    const grid = gridRef.current;
    if (!box || !grid) return;
    box.scrollTop = grid.offsetTop + (SCROLL_TO_HOUR - hours.start) * HOUR_PX - (headRef.current?.offsetHeight ?? 0) - LABEL_ROOM_PX;
  }, [hours.start]);

  return (
    <div ref={scrollRef} className="panel relative max-h-[calc(100dvh-13rem)] min-h-[24rem] overflow-auto overscroll-contain">
      {/* Below md the page shows the week as a list (CalendarAgenda); from there the columns shrink to fit. */}
      <div className="grid min-w-[40rem] grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
        <div ref={headRef} className="sticky top-0 z-30 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
        {days.map((d) => {
          const today = sameDay(d, now);
          return (
            <div key={localDateKey(d)} className="sticky top-0 z-30 flex items-center justify-between border-b border-l border-zinc-200 bg-white px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
              <span className={`text-xs ${today ? 'font-semibold text-sky-700 dark:text-sky-400' : 'text-muted'}`}>
                {d.toLocaleDateString('en-US', { weekday: 'short' })} <span className="tabular-nums">{d.getDate()}</span>
              </span>
              <button type="button" className="btn-icon h-7 w-7 p-0" onClick={() => onNew(localDateKey(d))}
                aria-label={`New interview on ${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`}>
                <Plus size={13} aria-hidden />
              </button>
            </div>
          );
        })}

        {hasAllDay && (
          <>
            <div className="border-b border-zinc-200 px-1 py-1 text-right text-micro text-muted dark:border-zinc-800">all day</div>
            {days.map((d) => (
              <div key={`ad-${localDateKey(d)}`} className="space-y-0.5 border-b border-l border-zinc-200 p-0.5 dark:border-zinc-800">
                {events.filter((e) => e.allDay && sameDay(e.start, d)).map((e) => (
                  <button key={e.id} type="button" onClick={() => onOpen(e.row)} aria-label={eventLabel(e)}
                    className={`block w-full truncate rounded border px-1 py-0.5 text-left text-micro ${eventClass(e)}`}>
                    {isRejected(e.row) && <XCircle size={10} className="mr-0.5 inline align-[-1px]" aria-hidden />}
                    {e.row.companyName || 'Interview'} · {eventDetail(e)}{eventStatusSuffix(e)}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}

        <div ref={gridRef} className="relative" style={{ height }}>
          {Array.from({ length: hours.end - hours.start }, (_, i) => (
            <div key={i} className="absolute right-1 -translate-y-1/2 text-micro text-muted" style={{ top: i * HOUR_PX }}>
              {i === 0 ? '' : hourLabel(hours.start + i)}
            </div>
          ))}
        </div>
        {days.map((d) => {
          const key = localDateKey(d);
          const dayEvents = layoutDayEvents(events.filter((e) => !e.allDay && sameDay(e.start, d)));
          const today = sameDay(d, now);
          const nowTop = ((now.getHours() - hours.start) * 60 + now.getMinutes()) / 30 * SLOT_PX;
          return (
            <div key={key} className="relative border-l border-zinc-200 dark:border-zinc-800" style={{ height }}>
              {Array.from({ length: slots }, (_, i) => {
                const minutes = hours.start * 60 + i * 30;
                const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
                return (
                  <button
                    key={i}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    className={`absolute inset-x-0 hover:bg-sky-50 dark:hover:bg-sky-950/30 ${i % 2 === 0 ? 'border-t border-zinc-100 dark:border-zinc-800/70' : ''}`}
                    style={{ top: i * SLOT_PX, height: SLOT_PX }}
                    onClick={() => onNew(key, time)}
                  />
                );
              })}
              {today && nowTop >= 0 && nowTop <= height && (
                <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: nowTop }} aria-hidden />
              )}
              {dayEvents.map((e) => {
                const top = ((e.start.getHours() - hours.start) * 60 + e.start.getMinutes()) / 30 * SLOT_PX;
                const mins = Math.max(20, (e.end.getTime() - e.start.getTime()) / 60000);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onOpen(e.row)}
                    aria-label={eventLabel(e)}
                    className={`absolute z-20 overflow-hidden rounded-md border px-1 py-0.5 text-left text-micro leading-tight shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600 dark:focus-visible:outline-sky-400 ${eventClass(e)}`}
                    style={{
                      top,
                      height: Math.max(mins / 30 * SLOT_PX - 2, 18),
                      left: `calc(${(e.col / e.cols) * 100}% + 2px)`,
                      width: `calc(${100 / e.cols}% - 4px)`,
                    }}
                  >
                    <span className="flex items-center gap-1 font-medium">
                      {isRejected(e.row) && <XCircle size={10} className="shrink-0" aria-hidden />}
                      {e.row.hasCaller && <PhoneCall size={10} className="shrink-0" aria-hidden />}
                      <span className="truncate">{e.row.companyName || 'Interview'}</span>
                    </span>
                    <span className="block truncate opacity-80">{timeText(e.start)} · {eventDetail(e)}{eventStatusSuffix(e)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
