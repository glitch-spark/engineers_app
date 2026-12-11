/** What every date helper shows for an empty or unreadable value. */
const NONE = '—';

/** `YYYY-MM-DD`: a calendar day with no time and no time zone. */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

type DateInput = string | number | Date | null | undefined;

interface DateOptions {
  /** IANA zone the instant is shown in (default: the browser's; an unknown name falls back to it). Calendar days ignore it. */
  timeZone?: string;
}

/** The instant to show, and whether it is a bare calendar day (formatted in UTC so it never moves a day). */
function parse(value: DateInput): { date: Date; calendarDay: boolean } | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const day = DATE_ONLY.exec(value.trim());
    if (day) {
      const [y, m, d] = [Number(day[1]), Number(day[2]) - 1, Number(day[3])];
      const date = new Date(Date.UTC(y, m, d));
      // Date.UTC rolls 2026-02-31 over into March: that is not a real day.
      const real = date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d;
      return real ? { date, calendarDay: true } : null;
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : { date, calendarDay: false };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function format(value: DateInput, withTime: boolean, timeZone: string | undefined): string {
  const parsed = parse(value);
  if (!parsed) return NONE;
  const time = withTime && !parsed.calendarDay;
  const zone = parsed.calendarDay ? 'UTC' : timeZone;
  const key = `${time ? 'dt' : 'd'}|${zone ?? ''}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(time ? { hour: 'numeric', minute: '2-digit' } : {}),
    };
    try {
      formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
    } catch {
      // An unknown zone name (a bad saved setting) is a RangeError: show the time in the default zone instead.
      formatter = new Intl.DateTimeFormat('en-US', options);
    }
    formatters.set(key, formatter);
  }
  // Some engines put a narrow no-break space before AM/PM; keep one look everywhere.
  return formatter.format(parsed.date).replace(/ /g, ' ');
}

/** "Dec 11, 2026". A `YYYY-MM-DD` string is that calendar day in every time zone; empty or invalid → "—". */
export function formatDate(value: DateInput, opts: DateOptions = {}): string {
  return format(value, false, opts.timeZone);
}

/** "Dec 11, 2026, 9:57 AM". A `YYYY-MM-DD` string has no time, so it shows the day only; empty or invalid → "—". */
export function formatDateTime(value: DateInput, opts: DateOptions = {}): string {
  return format(value, true, opts.timeZone);
}
