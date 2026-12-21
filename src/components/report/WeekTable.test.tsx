// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { WeekPlan } from '../../api/endpoints';
import { evenSplitRest } from '../../lib/weekSplit';
import WeekTable from './WeekTable';

afterEach(cleanup);

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const MON = '2026-12-14';
const TUE = '2026-12-15';
const SAT = '2026-12-19';
const day = (date: string, over: object = {}) => ({
  date, logged: false, submitted: false, late: false, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0, ...over,
});
const week = (goal: number, over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: MON, exists: true, draft: false, userId: 'u',
  goal: { ...counts, bidsSelf: goal }, done: counts,
  routines: [], weeklyGoals: [], progress: {}, recapNotes: '', stages: { self: {}, caller: {} },
  days: [], plansOwnWeek: true, dayBids: {}, satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});
const setup = (w: WeekPlan, props: Partial<React.ComponentProps<typeof WeekTable>> = {}) => {
  const onSaveSplit = vi.fn().mockResolvedValue(undefined);
  const onOpenDay = vi.fn();
  render(<WeekTable week={w} today={TUE} readOnly={false} onSaveSplit={onSaveSplit} onOpenDay={onOpenDay} {...props} />);
  return { onSaveSplit, onOpenDay };
};

describe('WeekTable', () => {
  it('renders a posted day as text, not an input', () => {
    setup(week(1200, { days: [day(MON, { submitted: true, goal: { ...counts, bidsSelf: 150 } })] }));
    expect(screen.queryByLabelText('Bids planned for Mon, Dec 14')).toBeNull();
    expect(screen.getByText('150')).toBeTruthy();
    expect(screen.getByText('posted')).toBeTruthy();
  });

  it('lets the person type a target for an unposted day, sending only what was typed', () => {
    const { onSaveSplit } = setup(week(1200));
    const input = screen.getByLabelText('Bids planned for Tue, Dec 15') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('200');
    fireEvent.change(input, { target: { value: '120' } });
    fireEvent.blur(input);
    expect(onSaveSplit).toHaveBeenCalledWith({ [TUE]: 120 });
  });

  it('says how many Mon-Fri bids are left to plan', () => {
    setup(week(1200, { dayBids: { [MON]: 250 } }));
    expect(screen.getByText('750 Mon–Fri bids left to plan')).toBeTruthy();
  });

  it('warns, with an alert, when the split is over the goal', () => {
    const { onSaveSplit } = setup(week(1200, { dayBids: { [MON]: 1100 } }));
    expect(screen.getByRole('alert').textContent).toBe('100 Mon–Fri bids over the goal');
    // the warning never blocks saving: an over-goal day value still goes out
    const input = screen.getByLabelText('Bids planned for Tue, Dec 15');
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(onSaveSplit).toHaveBeenCalledWith({ [MON]: 1100, [TUE]: 500 });
  });

  it('keeps Saturday on its own counter', () => {
    setup(week(1200, { dayBids: { [MON]: 900, [SAT]: 200 } }));
    expect(screen.getByText('Saturday bids all planned')).toBeTruthy();
    expect(screen.getByText('100 Mon–Fri bids left to plan')).toBeTruthy();
  });

  it('splits evenly on request', () => {
    const w = week(1200, { days: [day(MON, { submitted: true, goal: { ...counts, bidsSelf: 150 } })] });
    const { onSaveSplit } = setup(w);
    fireEvent.click(screen.getByRole('button', { name: 'Split evenly' }));
    expect(onSaveSplit).toHaveBeenCalledWith(evenSplitRest(w));
    expect(onSaveSplit.mock.calls[0][0]).not.toHaveProperty(MON);
  });

  it('keeps a posted day\'s stored value when splitting evenly', () => {
    const w = week(1200, { dayBids: { [MON]: 180 }, days: [day(MON, { submitted: true, goal: { ...counts, bidsSelf: 180 } })] });
    const { onSaveSplit } = setup(w);
    fireEvent.click(screen.getByRole('button', { name: 'Split evenly' }));
    expect(onSaveSplit).toHaveBeenCalledWith({ [MON]: 180, ...evenSplitRest(w) });
    expect(onSaveSplit.mock.calls[0][0][MON]).toBe(180);
    expect(Object.keys(onSaveSplit.mock.calls[0][0]).length).toBe(6);
  });

  it('puts the daily update button on today only', () => {
    const { onOpenDay } = setup(week(1200));
    const btn = screen.getByRole('button', { name: /update/i });
    expect(within(btn.closest('tr') as HTMLElement).getByText('Tue, Dec 15')).toBeTruthy();
    fireEvent.click(btn);
    expect(onOpenDay).toHaveBeenCalledWith(TUE);
  });

  it('renders nothing editable when read-only', () => {
    setup(week(1200), { readOnly: true });
    expect(screen.queryAllByRole('spinbutton').length).toBe(0);
    expect(screen.queryByRole('button', { name: 'Split evenly' })).toBeNull();
    expect(screen.queryByRole('button', { name: /update/i })).toBeNull();
    expect(screen.queryByText('200')).toBeNull(); // an unplanned day is not shown as its even share
  });

  it('still renders every day when there is no goal', () => {
    setup(week(0, { satGoal: null }));
    expect(screen.getAllByRole('row').length).toBe(7);
    const inputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    expect(inputs.length).toBe(6);
    expect(inputs.every((i) => !i.disabled)).toBe(true);
  });

  it('shows a spinner and blocks a second save while saving', () => {
    const { onSaveSplit } = setup(week(1200));
    onSaveSplit.mockReturnValue(new Promise(() => {}));
    const btn = screen.getByRole('button', { name: 'Split evenly' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onSaveSplit).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByLabelText('Bids planned for Tue, Dec 15') as HTMLInputElement).readOnly).toBe(true);
  });

  it('opens any day from its name, a past one and in read-only mode too', () => {
    const { onOpenDay } = setup(week(1200), { readOnly: true });
    fireEvent.click(screen.getByRole('button', { name: /Mon, Dec 14/ }));
    expect(onOpenDay).toHaveBeenCalledWith(MON);
  });
});
