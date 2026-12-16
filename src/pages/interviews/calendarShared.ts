import type { InterviewRoundRow } from '../../api/endpoints';
import { isLegacyAllDay, type CalEvent } from '../../lib/calendarLayout';
import { interviewStatusLabel, normalizeInterviewStatus, stageBadgeClass, stageLabel } from '../../lib/stageBadge';
import { toWall } from '../../lib/interviewTimezone';

/** `cls` / `detail` override the stage colour and the stage text (the Callers calendar shows the caller). */
export type RoundEvent = CalEvent & { row: InterviewRoundRow; cls?: string; detail?: string };

/** Events on `tz`'s wall clock (see toWall), so layout can use local Date getters. */
export function toEvents(rows: InterviewRoundRow[], tz: string): RoundEvent[] {
  return rows.map((row) => {
    const start = toWall(new Date(row.scheduledAt), tz);
    const end = row.endsAt ? toWall(new Date(row.endsAt), tz) : new Date(start.getTime() + 60 * 60000);
    return { id: row.roundId, start, end: end > start ? end : new Date(start.getTime() + 30 * 60000), allDay: isLegacyAllDay(row.scheduledAt, row.endsAt), row };
  });
}

/** How a round's status marks its chip, whatever colours it (stage or caller): canceled is muted and struck through.
 *  Rejected is marked by an icon (`isRejected`) and the " · Rejected" text, not a colour that a caller's hue could match. */
export function statusDecoration(row: InterviewRoundRow): string {
  return normalizeInterviewStatus(row.status) === 'canceled' ? 'opacity-60 line-through' : '';
}

export function isRejected(row: InterviewRoundRow): boolean {
  return normalizeInterviewStatus(row.status) === 'rejected';
}

/** Stage colour; canceled rounds are muted and struck through. */
export function roundClass(row: InterviewRoundRow): string {
  return `${stageBadgeClass(row.stage)} ${statusDecoration(row)}`;
}

/** The chip's colour (stage, or the caller's on the Callers calendar) plus its status mark. */
export function eventClass(e: RoundEvent): string {
  return `${e.cls ?? stageBadgeClass(e.row.stage)} ${statusDecoration(e.row)}`;
}

/** " · Canceled" / " · Rejected" after a chip's text, so the status isn't shown by colour or strike-through alone. */
export function eventStatusSuffix(e: RoundEvent): string {
  const status = normalizeInterviewStatus(e.row.status);
  return status === 'canceled' || status === 'rejected' ? ` · ${interviewStatusLabel(status)}` : '';
}

/** A chip's accessible name, with its day: "Thursday, Dec 10, 12:30 PM, Lumen Health · Intro · Canceled". */
export function eventLabel(e: RoundEvent): string {
  const day = e.start.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  return `${day}, ${e.allDay ? 'all day' : timeText(e.start)}, ${e.row.companyName || 'Interview'} · ${eventDetail(e)}${eventStatusSuffix(e)}`;
}

export function eventDetail(e: RoundEvent): string {
  return e.detail ?? stageLabel(e.row.stage);
}

export function timeText(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseLocalDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** "Sep 28 – Oct 4, 2026" or "September 2026". */
export function rangeLabel(view: 'week' | 'month', days: Date[], anchor: Date): string {
  if (view === 'month') return anchor.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const a = days[0];
  const b = days[days.length - 1];
  const sameYear = a.getFullYear() === b.getFullYear();
  const left = a.toLocaleString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const right = b.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `${left} – ${right}`;
}
