// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { WeekPlan } from '../../api/endpoints';
import WeekGoalStrip from './WeekGoalStrip';

afterEach(cleanup);

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const DATES = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
const WEDNESDAY = DATES[2];
const split = (bids: number[]) => Object.fromEntries(DATES.map((d, i) => [d, bids[i]]));
const days = (done: number[]) => done.map((n, i) => ({
  date: DATES[i], logged: true, submitted: false, late: false, goal: counts, done: { ...counts, bidsSelf: n }, itemsDone: 0, itemsTotal: 0,
}));
// Goal: 1,000 Mon to Fri + 200 Saturday, 300 bidder, 6 interviews. Planned to Wednesday 640, done 595.
const week = (over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: DATES[0], exists: true, draft: false, userId: 'u',
  goal: { ...counts, bidsSelf: 1200, bidsBidder: 300, interviewsSelf: 6 },
  done: { ...counts, bidsSelf: 595, bidsBidder: 155, interviewsSelf: 2, interviewsCaller: 1 },
  routines: [], weeklyGoals: [], progress: {}, recapNotes: '', stages: { self: {}, caller: {} },
  days: days([230, 190, 175]), plansOwnWeek: true, dayBids: split([220, 220, 200, 200, 160, 200]),
  satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});
const show = (over: Partial<WeekPlan> = {}, today = WEDNESDAY) => {
  render(<WeekGoalStrip week={week(over)} today={today} />);
  return screen.queryAllByRole('listitem').map((r) => r.textContent);
};

describe('WeekGoalStrip', () => {
  it("shows the four goals, and how far the Mon to Fri bids are from what was planned to date", () => {
    expect(show()).toEqual([
      'Bids Mon to Fri595 / 1,00045 behind plan',
      'Bids Saturday0 / 200200 to go',
      'Bidder bids155 / 300145 to go',
      'Interviews3 / 63 to go',
    ]);
  });

  it('says ahead of plan and on plan', () => {
    expect(show({ days: days([230, 230, 200]) })[0]).toContain('20 ahead of plan');
    cleanup();
    expect(show({ days: days([220, 220, 200]) })[0]).toContain('On plan');
  });

  it('expects the even split when the person has planned no day', () => {
    expect(show({ dayBids: {} })[0]).toContain('5 behind plan'); // 200 a day
  });

  it("counts a posted day at its frozen target, not the stored plan", () => {
    const posted = days([230, 190, 175]).map((d, i) => (i === 0 ? { ...d, submitted: true, goal: { ...counts, bidsSelf: 300 } } : d));
    expect(show({ days: posted })[0]).toContain('125 behind plan');
  });

  it('does not read as behind on a Monday the person left unplanned', () => {
    expect(show({ days: days([0]), dayBids: split([0, 300, 300, 200, 200, 200]) }, DATES[0])[0]).toContain('1,000 to go');
  });

  it('says how many are to go in a week that has not started', () => {
    const rows = show({ days: [], done: counts }, '2026-12-20');
    expect(rows[0]).toContain('1,000 to go');
    expect(rows.join()).not.toMatch(/behind|short/);
  });

  it('says how short of the goal a finished week ended, however little was planned', () => {
    const rows = show({ dayBids: split([100, 100, 100, 0, 0, 0]) }, '2026-12-28');
    expect(rows[0]).toContain('405 short of goal');
    expect(rows[1]).toContain('200 short of goal');
    expect(rows[3]).toContain('3 short of goal');
  });

  it('on Saturday, Mon to Fri is over but the rest is still to go', () => {
    const rows = show({}, DATES[5]);
    expect(rows[0]).toContain('405 short of goal');
    expect(rows[1]).toContain('200 to go');
  });

  it('says Goal reached when the goal is met', () => {
    expect(show({ days: days([500, 500, 50, 0, 0, 200]) }).slice(0, 2)).toEqual([
      'Bids Mon to Fri1,050 / 1,000Goal reached', 'Bids Saturday200 / 200Goal reached',
    ]);
  });

  it('reads a missing Saturday number as the even share, and 0 as no Saturday goal', () => {
    expect(show({ satGoal: null }).slice(0, 2).join()).toMatch(/\/ 1,000.*\/ 200/);
    cleanup();
    const rows = show({ satGoal: { bidsSelf: 0, bidsBidder: null } });
    expect(rows[0]).toContain('595 / 1,200');
    expect(rows[1]).toBe('Bids Saturday0No goal set');
  });

  it('tells the person there is no goal yet when every number is 0', () => {
    expect(show({ goal: counts, done: counts, days: [], satGoal: null })).toEqual([]);
    expect(screen.getByText('No goal for this week yet. Your admin sets it.')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('shows what was done when there is no goal at all', () => {
    const rows = show({ goal: counts, satGoal: null });
    expect(screen.queryByText(/No goal for this week yet/)).toBeNull();
    expect(rows[0]).toBe('Bids Mon to Fri595No goal set');
    expect(rows[3]).toBe('Interviews3No goal set');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('labels the progress bars for screen readers', () => {
    show();
    const bar = screen.getByRole('progressbar', { name: 'Bids Mon to Fri' });
    expect(bar.getAttribute('aria-valuetext')).toBe('595 of 1,000');
    expect(bar.getAttribute('aria-valuenow')).toBe('595');
    expect(bar.getAttribute('aria-valuemax')).toBe('1000');
  });

  it('keeps aria-valuenow within aria-valuemax when over the goal', () => {
    show({ days: days([1100]) });
    const bar = screen.getByRole('progressbar', { name: 'Bids Mon to Fri' });
    expect(bar.getAttribute('aria-valuenow')).toBe('1000');
    expect(bar.getAttribute('aria-valuetext')).toBe('1,100 of 1,000');
  });
});
