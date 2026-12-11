import { afterEach, describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './dates';

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('formatDate', () => {
  it.each(['America/Los_Angeles', 'Asia/Tokyo', 'UTC'])('a YYYY-MM-DD string is that calendar day in %s', (tz) => {
    process.env.TZ = tz;
    expect(formatDate('2026-12-11')).toBe('Dec 11, 2026');
    expect(formatDate('2026-01-01')).toBe('Jan 1, 2026');
  });

  it('a calendar day ignores the timeZone option', () => {
    expect(formatDate('2026-12-11', { timeZone: 'Pacific/Kiritimati' })).toBe('Dec 11, 2026');
  });

  it('formats an instant in the given time zone', () => {
    expect(formatDate('2026-12-11T02:00:00Z', { timeZone: 'America/New_York' })).toBe('Dec 10, 2026');
    expect(formatDate(Date.UTC(2026, 11, 11, 12), { timeZone: 'UTC' })).toBe('Dec 11, 2026');
    expect(formatDate(new Date(Date.UTC(2026, 11, 11, 12)), { timeZone: 'UTC' })).toBe('Dec 11, 2026');
  });

  it('shows a dash for empty, null and invalid values', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDate('nope')).toBe('—');
    expect(formatDate('2026-02-31')).toBe('—');
    expect(formatDate(new Date('nope'))).toBe('—');
  });
});

describe('formatDateTime', () => {
  it('formats an instant with the time in the given time zone', () => {
    expect(formatDateTime('2026-12-11T14:57:00Z', { timeZone: 'America/New_York' })).toBe('Dec 11, 2026, 9:57 AM');
  });

  it('a calendar day has no time to show', () => {
    process.env.TZ = 'America/Los_Angeles';
    expect(formatDateTime('2026-12-11')).toBe('Dec 11, 2026');
  });

  it('shows a dash for empty, null and invalid values', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('')).toBe('—');
    expect(formatDateTime('nope')).toBe('—');
  });

  it('falls back to the default zone for an invalid time zone instead of throwing', () => {
    const iso = '2026-12-11T09:57:00Z';
    expect(() => formatDateTime(iso, { timeZone: 'Not/AZone' })).not.toThrow();
    expect(formatDateTime(iso, { timeZone: 'Not/AZone' })).toBe(formatDateTime(iso));
    expect(formatDate(iso, { timeZone: 'nonsense' })).toBe(formatDate(iso));
  });
});
