import { zonedDateKey, zonedParts } from './interviewTimezone';
import { addDays } from './week';

/** Standup days are Chicago days, and a day's standup opens at 18:00 there (the server's `NUDGE_TZ` / `NUDGE_AT`). */
const STANDUP_TZ = 'America/Chicago';
const OPENS_AT = 18;

/** The Chicago date (`YYYY-MM-DD`), and whether today's standup is open. */
export interface StandupClock { today: string; open: boolean }

export function standupClock(now: Date = new Date()): StandupClock {
  return { today: zonedDateKey(now, STANDUP_TZ), open: zonedParts(now, STANDUP_TZ).h >= OPENS_AT };
}

export type StandupStatus = 'posted' | 'late' | 'due' | 'later' | 'missed' | 'upcoming';

export const STATUS_LABEL: Record<StandupStatus, string> = {
  posted: 'Posted', late: 'Posted late', due: 'Due now', later: 'Due 6 PM', missed: 'Missed', upcoming: 'Upcoming',
};

export function standupStatus(a: { date: string; submitted: boolean; late: boolean }, clock: StandupClock): StandupStatus {
  if (a.submitted) return a.late ? 'late' : 'posted';
  if (a.date === clock.today) return clock.open ? 'due' : 'later';
  return a.date < clock.today ? 'missed' : 'upcoming';
}

/** How many standups a person should have posted by now in the week of `weekStart` (a Monday); Sunday never has one. */
export function standupsDue(weekStart: string, clock: StandupClock): number {
  return [0, 1, 2, 3, 4, 5].map((n) => addDays(weekStart, n))
    .filter((d) => d < clock.today || (d === clock.today && clock.open)).length;
}
