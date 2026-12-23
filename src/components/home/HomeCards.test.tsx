// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import WeekTable from './WeekTable';

vi.mock('../../lib/useInterviewTimezone', () => ({ useInterviewTimezone: () => ({ tz: 'America/Chicago' }) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-11-18T12:00:00-06:00')); // a Wednesday
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

/** The week as an older server sends it: none of the redesign's fields. */
const week = (o: object = {}) => ({
  week: { start: '2026-11-16', end: '2026-11-21' },
  bids: { self: 0, bidder: 0, total: 734, target: 2000, pace: { expected: 800, behindBy: 66, perDayNeeded: 1, onTrack: false }, percentile: null },
  interviews: { done: 5, self: 0, caller: 0, target: 10, pace: { expected: 4, behindBy: 0, perDayNeeded: null, onTrack: true }, percentile: null },
  stages: [], streak: 0, hasWeeklyPlan: true,
  routines: { done: 11, expected: 15 }, weeklyGoals: [], ...o,
});
const DATES = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
const byDay = (done: number[], target: number | null = 400) => DATES.map((date, i) => ({ date, done: done[i], target }));
const bids = (o: object = {}) => ({ ...week().bids, byDay: byDay([410, 400, 124, 0, 0]), ...o });
const days = (states: (string | [string, number, number])[]) => states.map((s, i) => (
  typeof s === 'string' ? { date: DATES[i], state: s, value: null, target: null } : { date: DATES[i], state: s[0], value: s[1], target: s[2] }
));
const wrap = (ui: React.ReactElement) =>
  render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}><MemoryRouter>{ui}</MemoryRouter></SWRConfig>);

describe('WeekTable (This week, read-only)', () => {
  const round = (o: object = {}) => ({
    date: '2026-11-18', interviewId: 'i1', companyName: 'Acme', stage: 'tech1', at: '2026-11-18T16:00:00Z', who: 'self', callerName: null, status: 'passed', ...o,
  });
  const full = () => week({
    bids: {
      ...week().bids,
      byDay: DATES.map((date, i) => ({ date, done: [410, 380, 124, 0, 0][i], target: 400, self: [200, 180, 60, 0, 0][i], bidder: [210, 200, 64, 0, 0][i] })),
      week: { self: 440, selfTarget: 1000, bidder: 474, bidderTarget: null, total: 914, target: 2000 },
    },
    interviews: { ...week().interviews, done: 3, self: 2, caller: 1, target: 4, rounds: [
      round({ date: '2026-11-16', interviewId: 'i0', companyName: 'Old Co', stage: 'intro', at: '2026-11-16T15:00:00Z', status: 'scheduled' }),
      round({ date: '2026-11-17', interviewId: 'i2', companyName: 'Hooli', at: '2026-11-17T20:30:00Z', who: 'caller', callerName: 'Sam', status: 'canceled' }),
      round(),
      round({ interviewId: 'i3', companyName: 'Globex', stage: 'intro', at: '2026-11-18T20:00:00Z', who: 'caller', status: 'scheduled' }),
    ] },
    routines: { done: 1, expected: 5, rows: [
      { id: 'a', text: 'Send 50 emails', days: days(['done', 'missed', ['short', 30, 50], 'future', 'future']), doneDays: 1, totalDays: 5 },
    ] },
  });
  const show = (w: object) => wrap(<WeekTable week={w as never} today="2026-11-18" />);
  const rowOf = (name: string | RegExp) => screen.getByRole('rowheader', { name }).closest('tr') as HTMLElement;
  const cells = (name: string | RegExp) => within(rowOf(name)).getAllByRole('cell').map((c) => c.textContent);

  it('one table: the days with their dates and today marked, then Week and Planned', () => {
    show(full());
    const table = screen.getByRole('table', { name: 'This week' });
    expect(table.parentElement?.className).toContain('overflow-x-auto');
    expect([...table.querySelectorAll('thead th')].map((h) => [h.textContent, h.getAttribute('scope')])).toEqual([
      ['Row', 'col'], ['Mon 16', 'col'], ['Tue 17', 'col'], ['Wed 18 · today', 'col'], ['Thu 19', 'col'], ['Fri 20', 'col'], ['Week', 'col'], ['Planned', 'col'],
    ]);
    expect(within(table).queryByRole('checkbox')).toBeNull();
    expect(within(table).queryByRole('button')).toBeNull();
  });

  it('Bids: each day against its target, days to come with the target they need (muted), then the self and bidder rows', () => {
    show(full());
    expect(cells('Bids')).toEqual(['410', '380, under target', '124, under target', '400 planned', '400 planned', '914, under target', '2,000']);
    expect(within(rowOf('Bids')).getAllByRole('cell')[3].className).toContain('text-muted');
    const [mon, tue] = within(rowOf('Bids')).getAllByRole('cell');
    expect(mon.className).toContain('emerald');
    expect(tue.className).toContain('amber');
    expect(cells('self')).toEqual(['200', '180', '60', '', '', '440', '1,000']);
    expect(cells('bidder')).toEqual(['210', '200', '64', '', '', '474', '–']);
  });

  it("Interviews: each day lists its rounds with the time, stage, who takes it and the status in words", () => {
    show(full());
    expect(rowOf(/^Interviews/).querySelector('th')?.textContent).toBe('Interviewsself 2 · caller 1');
    expect(cells(/^Interviews/)).toEqual([
      'Old Co9:00 AM · Intro · selfnot marked',
      'Hooli2:30 PM · Tech round 1 · caller Samcanceled',
      'Acme10:00 AM · Tech round 1 · selfpassedGlobex2:00 PM · Intro · callerscheduled',
      '–', '–', '3, under target', '4',
    ]);
    // the badge colours (status only, no violet)
    expect(screen.getByText('Old Co').parentElement?.className).toContain('badge-warning'); // scheduled on a day before today
    expect(screen.getByText('Globex').parentElement?.className).toContain('badge-info');
    expect(screen.getByText('Acme').parentElement?.className).toContain('badge-success');
    expect(screen.getByText('Hooli').parentElement?.className).toContain('badge-neutral');
    expect(screen.getByText('Hooli').className).toContain('line-through');
    expect(screen.getByRole('link', { name: 'Acme' }).getAttribute('href')).toBe('/interviews?panel=i1');
  });

  it("the Interviews row's day cells line up right, like the day headers and the numbers above; the cards keep their text left", () => {
    show(full());
    const table = screen.getByRole('table', { name: 'This week' });
    const heads = [...table.querySelectorAll('thead th')].slice(1, 6);
    expect(heads.every((h) => h.className.includes('text-right'))).toBe(true);
    const days = within(rowOf(/^Interviews/)).getAllByRole('cell').slice(0, 5);
    expect(days.every((c) => c.className.includes('text-right') && !c.className.includes('text-left'))).toBe(true);
    expect(screen.getByText('Acme').parentElement?.className).toContain('text-left');
    // Its scroll box is positioned, so the table's screen-reader-only words can't widen the page on a phone.
    expect(table.parentElement?.className).toContain('relative');
  });

  it('Daily to-dos: a heading row, then each routine with its marks, days done and days planned', () => {
    show(full());
    expect(screen.getByRole('rowheader', { name: 'Daily to-dos' })).toBeTruthy();
    expect(within(rowOf('Send 50 emails')).getAllByRole('cell').map((c) => [c.getAttribute('aria-label'), c.textContent])).toEqual([
      ['Mon: done', '✓'], ['Tue: missed', '✗'], ['Wed: 30 of 50, short of the target', '30 / 50'],
      ['Thu: still to come', ''], ['Fri: still to come', ''], [null, '1'], [null, '5'],
    ]);
  });

  it('the legend names only the colours the week uses, in a fixed order', () => {
    show(full());
    expect(within(screen.getByRole('list', { name: 'Interview colours' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      ['scheduled', 'not marked', 'passed', 'canceled'],
    );
  });

  it('a week without interviews has no legend', () => {
    show(week({ bids: bids() }));
    expect(screen.queryByRole('list', { name: 'Interview colours' })).toBeNull();
  });

  describe('on a phone', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {},
      }));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('the week is a list of days, not a table that scrolls sideways', () => {
      show(full());
      expect(screen.queryByRole('table')).toBeNull();
      const items = within(screen.getByRole('list', { name: 'This week' })).getAllByRole('listitem');
      expect(items.map((li) => li.textContent)).toEqual([
        'Mon 16410 / 400 bidsself 200 · bidder 210to-dos 1 of 1Old Co9:00 AM · Intro · selfnot marked',
        'Tue 17380 / 400 bidsself 180 · bidder 200to-dos 0 of 1Hooli2:30 PM · Tech round 1 · caller Samcanceled',
        'Wed 18 · today124 / 400 bidsself 60 · bidder 64to-dos 0 of 1Acme10:00 AM · Tech round 1 · selfpassedGlobex2:00 PM · Intro · callerscheduled',
        'Thu 19400 planned', 'Fri 20400 planned',
      ]);
      expect(items[2].getAttribute('aria-current')).toBe('date');
      expect(screen.getByText(/^Week/).textContent).toBe('Week 914 of 2,000 bids · 3 of 4 interviews');
      expect(screen.getByRole('link', { name: 'Acme' }).getAttribute('href')).toBe('/interviews?panel=i1');
    });
  });

  it('an older server (days, but no self / bidder / rounds / routine rows): the rows show what they have', () => {
    show(week({ bids: bids() }));
    expect(cells('Bids')).toEqual(['410', '400', '124, under target', '400 planned', '400 planned', '734, under target', '2,000']);
    expect(cells('self')).toEqual(['–', '–', '–', '', '', '0', '–']);
    expect(cells(/^Interviews/)).toEqual(['', '', '', '', '', '5, under target', '10']);
    expect(screen.queryByText('Daily to-dos')).toBeNull();
  });

  it('no days at all: no table', () => {
    show(week());
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
