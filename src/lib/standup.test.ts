import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayStatus, STATUS_LABEL, standupClock, standupStatus, standupsDue } from './standup';

const clock = { today: '2026-12-23', open: true };
const closed = { ...clock, open: false };
const day = (date: string, submitted = false, late = false) => ({ date, submitted, late });

// The computer's zone must not matter: far east, far west, and a zone whose clocks change at midnight.
describe.each([['UTC', 0], ['Pacific/Kiritimati', -840], ['Pacific/Pago_Pago', 660], ['America/Santiago', 180]])('on a computer in %s', (tz, offset) => {
  beforeEach(() => { vi.stubEnv('TZ', tz); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('really runs in that zone', () => {
    expect(new Date('2026-12-23T12:00:00Z').getTimezoneOffset()).toBe(offset);
  });

  it.each([
    ['2026-12-24T00:30:00Z', '2026-12-23', true],
    ['2026-12-23T23:59:59Z', '2026-12-23', false],
    ['2026-12-24T00:00:00Z', '2026-12-23', true],
    // Midnight: hour 0 of the new day, never hour 24
    ['2026-12-24T05:59:59Z', '2026-12-23', true],
    ['2026-12-24T06:00:00Z', '2026-12-24', false],
    ['2027-01-01T06:30:00Z', '2027-01-01', false],
    // Summer time: 18:00 is 23:00Z, midnight is 05:00Z
    ['2026-07-01T22:59:00Z', '2026-07-01', false],
    ['2026-07-01T23:00:00Z', '2026-07-01', true],
    ['2026-07-02T05:00:00Z', '2026-07-02', false],
    // The days the clocks change (Mar 8 and Nov 1, 2026)
    ['2026-03-08T05:59:00Z', '2026-03-07', true],
    ['2026-03-08T06:00:00Z', '2026-03-08', false],
    ['2026-03-08T23:00:00Z', '2026-03-08', true],
    ['2026-11-01T05:00:00Z', '2026-11-01', false],
    ['2026-11-01T23:59:00Z', '2026-11-01', false],
    ['2026-11-02T00:00:00Z', '2026-11-01', true],
  ])('%s is %s in Chicago, open: %s', (at, today, open) => {
    expect(standupClock(new Date(at))).toEqual({ today, open });
  });

  it('counts the standups due from Monday to Saturday', () => {
    expect(standupsDue('2026-12-21', clock)).toBe(3);
    expect(standupsDue('2026-12-21', closed)).toBe(2);
    expect(standupsDue('2026-12-28', clock)).toBe(0);
    expect(standupsDue('2026-12-14', closed)).toBe(6);
    expect(standupsDue('2026-12-21', { today: '2026-12-26', open: true })).toBe(6);
    expect(standupsDue('2026-12-21', { today: '2026-12-27', open: false })).toBe(6);
    expect(standupsDue('2026-12-21', { today: '2026-12-27', open: true })).toBe(6);
    expect(standupsDue('2026-08-31', { today: '2026-09-06', open: true })).toBe(6); // Santiago skips midnight on Sep 6
    expect(standupsDue('2026-12-28', { today: '2027-01-02', open: true })).toBe(6);
  });
});

describe('standupStatus', () => {
  it.each([
    [day('2026-12-22'), clock, 'missed'],
    [day('2026-12-22', true, true), clock, 'late'],
    [day('2026-12-22', true), clock, 'posted'],
    [day('2026-12-23'), clock, 'due'],
    [day('2026-12-23'), closed, 'later'],
    [day('2026-12-23', true), closed, 'posted'],
    [day('2026-12-24'), clock, 'upcoming'],
    [day('2027-01-02'), clock, 'upcoming'],
  ] as const)('%j at %j is %s', (a, c, status) => {
    expect(standupStatus(a, c)).toBe(status);
  });

  it('has a label for each', () => {
    expect(STATUS_LABEL).toEqual({
      posted: 'Posted', late: 'Posted late', due: 'Due now', later: 'Due 6 PM', missed: 'Missed', upcoming: 'Upcoming',
    });
  });
});

describe('dayStatus', () => {
  it('gives a Sunday no status unless a standup was posted', () => {
    expect(dayStatus(day('2026-12-20'), clock)).toBeNull();
    expect(dayStatus(day('2026-12-27'), clock)).toBeNull();
    expect(dayStatus(day('2026-12-20', true), clock)).toBe('posted');
    expect(dayStatus(day('2026-12-20', true, true), clock)).toBe('late');
    expect(dayStatus(day('2026-12-22'), clock)).toBe('missed');
  });
});
