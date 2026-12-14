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
});
