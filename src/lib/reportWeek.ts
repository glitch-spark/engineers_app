/** Calendar dates of the Plans page and the goal inputs, as local dates (string versions: `week.ts`). */
import { toDateInputValue } from './dateRangePresets.ts';

/** `YYYY-MM-DD` of a local date. */
export function dateParam(d: Date): string {
  return toDateInputValue(d);
}

/** Parse a `YYYY-MM-DD` as a local date; null when malformed. */
export function parseDateParam(s: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

const SHORT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };

/** "Sep 28 – Oct 3" (Monday – Saturday); adds the year when it isn't this year. */
export function weekLabel(monday: Date): string {
  const saturday = addDays(monday, 5);
  const thisYear = new Date().getFullYear();
  const start = monday.toLocaleDateString('en-US', SHORT);
  const end = saturday.toLocaleDateString('en-US', SHORT);
  if (monday.getFullYear() !== saturday.getFullYear()) {
    return `${start}, ${monday.getFullYear()} – ${end}, ${saturday.getFullYear()}`;
  }
  return monday.getFullYear() === thisYear ? `${start} – ${end}` : `${start} – ${end}, ${saturday.getFullYear()}`;
}
