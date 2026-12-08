/** "2026-12-07" → "Mon 7 Dec" (the day is a calendar date, so UTC keeps it from shifting). */
export const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
