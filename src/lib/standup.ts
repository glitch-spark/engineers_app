import { useEffect, useState } from 'react';
import { zonedDateKey, zonedParts } from './interviewTimezone';
import { addDays, dayDate } from './week';

/** Standup days are Chicago days, and a day's standup opens at 18:00 there (the server's `NUDGE_TZ` / `NUDGE_AT`). */
const STANDUP_TZ = 'America/Chicago';
const OPENS_AT = 18;

/** The Chicago date (`YYYY-MM-DD`), and whether today's standup is open. */
export interface StandupClock { today: string; open: boolean }

export function standupClock(now: Date = new Date()): StandupClock {
  return { today: zonedDateKey(now, STANDUP_TZ), open: zonedParts(now, STANDUP_TZ).h >= OPENS_AT };
}

/** The clock, read again every minute: a page left open follows 6 PM and midnight in Chicago. */
export function useStandupClock(): StandupClock {
  const [clock, setClock] = useState(() => standupClock());
  useEffect(() => {
    const timer = setInterval(() => setClock(standupClock()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return clock;
}

export type StandupStatus = 'posted' | 'late' | 'due' | 'later' | 'missed' | 'upcoming';

export const STATUS_LABEL: Record<StandupStatus, string> = {
  posted: 'Posted', late: 'Posted late', due: 'Due now', later: 'Due 6 PM', missed: 'Missed', upcoming: 'Upcoming',
};

/** The status of a Monday to Saturday standup. There is no Sunday case: a Sunday has no standup, so don't ask for one. */
export function standupStatus(a: { date: string; submitted: boolean; late: boolean }, clock: StandupClock): StandupStatus {
  if (a.submitted) return a.late ? 'late' : 'posted';
  if (a.date === clock.today) return clock.open ? 'due' : 'later';
  return a.date < clock.today ? 'missed' : 'upcoming';
}

export const isSunday = (date: string) => dayDate(date).getDay() === 0;

/** The status of any day; null for a Sunday, unless a standup was posted for it. */
export const dayStatus = (a: { date: string; submitted: boolean; late: boolean }, clock: StandupClock): StandupStatus | null =>
  (isSunday(a.date) && !a.submitted ? null : standupStatus(a, clock));

/** How many standups a person should have posted by now in the week of `weekStart` (a Monday); Sunday never has one. */
export function standupsDue(weekStart: string, clock: StandupClock): number {
  return [0, 1, 2, 3, 4, 5].map((n) => addDays(weekStart, n))
    .filter((d) => d < clock.today || (d === clock.today && clock.open)).length;
}
