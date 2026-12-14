// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { WeekPlan } from '../../api/endpoints';
import WeekGoalStrip from './WeekGoalStrip';

afterEach(cleanup);

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const THURSDAY = '2026-11-19'; // 4 of 6 days elapsed in the week of 2026-11-16
const week = (goal: number, done: number, over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: '2026-11-16', exists: true, draft: false, userId: 'u',
  goal: { ...counts, bidsSelf: goal, interviewsSelf: goal ? 12 : 0 },
  done: { ...counts, bidsSelf: done, interviewsSelf: goal ? 8 : 0 },
  routines: [], weeklyGoals: [], progress: {}, recapNotes: '', stages: { self: {}, caller: {} },
  days: [], plansOwnWeek: true, satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});

describe('WeekGoalStrip', () => {
  it('shows the Mon-Fri and Saturday parts of the bid goal', () => {
    render(<WeekGoalStrip week={week(1200, 570)} today={THURSDAY} />);
    expect(screen.getByText('1,000 Mon–Fri + 200 Saturday')).toBeTruthy();
  });

  it('says how far behind the week is against the planned pace', () => {
    render(<WeekGoalStrip week={week(1200, 570)} today={THURSDAY} />);
    expect(screen.getByText('230 behind')).toBeTruthy();
  });

  it("says on pace when done is at or past tonight's share", () => {
    render(<WeekGoalStrip week={week(1200, 800)} today={THURSDAY} />);
    expect(screen.getAllByText('On pace').length).toBe(2);
  });

  it('tells the person there is no goal yet when every number is 0', () => {
    render(<WeekGoalStrip week={week(0, 0)} today={THURSDAY} />);
    expect(screen.getByText("No goal for this week yet. Your admin sets the week's bids and interviews.")).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('labels the progress bars for screen readers', () => {
    render(<WeekGoalStrip week={week(1200, 570)} today={THURSDAY} />);
    const bar = screen.getByRole('progressbar', { name: 'Bids' });
    expect(bar.getAttribute('aria-valuetext')).toBe('570 of 1,200');
    expect(bar.getAttribute('aria-valuenow')).toBe('570');
    expect(bar.getAttribute('aria-valuemax')).toBe('1200');
  });

  it('follows the planned pace, not elapsed days, once the person has planned', () => {
    // Everything planned Mon-Tue: by Thursday the whole 1,200 is due (fallback would say 800).
    render(<WeekGoalStrip week={week(1200, 570, { dayBids: { '2026-11-16': 600, '2026-11-17': 600 } })} today={THURSDAY} />);
    expect(screen.getByText('630 behind')).toBeTruthy();
  });

  it('does not read as behind on a Monday the person left unplanned', () => {
    const dayBids = { '2026-11-17': 300, '2026-11-18': 300, '2026-11-19': 250, '2026-11-20': 150, '2026-11-21': 200 };
    render(<WeekGoalStrip week={week(1200, 0, { dayBids })} today="2026-11-16" />);
    expect(screen.queryByText(/behind/)).toBeNull();
  });

  it('says Done when the goal is met', () => {
    render(<WeekGoalStrip week={week(1200, 1200)} today={THURSDAY} />);
    expect(screen.getByText('Done')).toBeTruthy();
  });

  it('says how many are to go before any day has passed', () => {
    render(<WeekGoalStrip week={week(1200, 570)} today="2026-11-15" />);
    expect(screen.getByText('630 to go')).toBeTruthy();
    expect(screen.getByText('4 to go')).toBeTruthy();
  });

  it('keeps interviews done against a 0 goal, without a progress bar', () => {
    const w = week(1200, 570, { goal: { ...counts, bidsSelf: 1200 }, done: { ...counts, bidsSelf: 570, interviewsSelf: 3 } });
    render(<WeekGoalStrip week={w} today={THURSDAY} />);
    expect(screen.getAllByRole('progressbar').length).toBe(1);
    expect(screen.getByText('No goal set')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('shows what was done when there is no goal at all', () => {
    render(<WeekGoalStrip week={week(0, 0, { done: { ...counts, bidsSelf: 5 } })} today={THURSDAY} />);
    expect(screen.queryByText(/No goal for this week yet/)).toBeNull();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps aria-valuenow within aria-valuemax when over the goal', () => {
    render(<WeekGoalStrip week={week(1200, 1300)} today={THURSDAY} />);
    const bar = screen.getByRole('progressbar', { name: 'Bids' });
    expect(bar.getAttribute('aria-valuenow')).toBe('1200');
    expect(bar.getAttribute('aria-valuetext')).toBe('1,300 of 1,200');
  });
});
