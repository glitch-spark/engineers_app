// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { WeekPlan } from '../../api/endpoints';
import WeekTable from './WeekTable';

afterEach(cleanup);

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const [MON, TUE, WED, , , SAT, SUN] = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const day = (date: string, over: object = {}) => ({
  date, logged: false, submitted: false, late: false, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0, ...over,
});
const week = (goal: number, over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: MON, exists: true, draft: false, userId: 'u',
  goal: { ...counts, bidsSelf: goal }, done: counts,
  routines: [], weeklyGoals: [], progress: {}, recapNotes: '', stages: { self: {}, caller: {} },
  days: [], plansOwnWeek: true, dayBids: {}, satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});
type Props = React.ComponentProps<typeof WeekTable>;
/** The table under a parent that keeps the bids. Today is Tuesday, before 6 PM. */
const setup = (w: WeekPlan, bids: Record<string, string> = {}, props: Partial<Props> = {}) => {
  const onBids = vi.fn();
  const onOpenDay = vi.fn();
  function Host() {
    const [shown, setShown] = useState(bids);
    return <WeekTable week={w} clock={{ today: TUE, open: false }} readOnly={false} bids={shown}
      onBids={(b) => { onBids(b); setShown((s) => ({ ...s, ...b })); }} onOpenDay={onOpenDay} {...props} />;
  }
  render(<Host />);
  return { onBids, onOpenDay };
};
const row = (label: string) => screen.getByRole('rowheader', { name: new RegExp(label) }).closest('tr') as HTMLElement;
const input = (label: string) => screen.queryByLabelText(`Bids planned for ${label}`) as HTMLInputElement | null;

describe('WeekTable planned bids', () => {
  it('has inputs for today and later days only; past and posted days are text', () => {
    setup(week(1200, { days: [day(WED, { submitted: true, goal: { ...counts, bidsSelf: 150 } })] }), { [MON]: '220', [WED]: '99' });
    expect(input('Mon, Dec 14')).toBeNull();
    expect(within(row('Mon, Dec 14')).getByText('220')).toBeTruthy();
    expect(input('Wed, Dec 16')).toBeNull();
    expect(row('Wed, Dec 16').textContent).toContain('150posted'); // frozen when posted, not the plan's 99
    expect(screen.getAllByRole('textbox').length).toBe(4);
  });

  it('reports the typed text of one day', () => {
    const { onBids } = setup(week(1200));
    expect(input('Tue, Dec 15')!.value).toBe('');
    fireEvent.change(input('Tue, Dec 15')!, { target: { value: '120' } });
    expect(onBids.mock.calls).toEqual([[{ [TUE]: '120' }]]);
  });

  it('hints at what "Split evenly" would give for the bids on screen, so hint, chip and button agree', () => {
    const { onBids } = setup(week(1200, { days: [
      day(TUE, { submitted: true, goal: { ...counts, bidsSelf: 220 } }), day(WED, { submitted: true, goal: { ...counts, bidsSelf: 200 } }),
    ] }), { [MON]: '220' });
    const hints = () => ['Thu, Dec 17', 'Fri, Dec 18', 'Sat, Dec 19'].map((d) => input(d)!.placeholder);
    expect(screen.getByText('360 Mon to Fri bids left to plan')).toBeTruthy();
    expect(hints()).toEqual(['180', '180', '200']);
    fireEvent.click(screen.getByRole('button', { name: 'Split evenly' }));
    expect(Object.values(onBids.mock.calls[0][0])).toEqual(hints());
  });

  it('says how many Mon to Fri bids are left to plan', () => {
    setup(week(1200), { [MON]: '250' });
    expect(screen.getByText('750 Mon to Fri bids left to plan')).toBeTruthy();
  });

  it('says when the plan is over the goal', () => {
    setup(week(1200), { [MON]: '1100' });
    expect(screen.getByText('100 Mon to Fri bids over the goal')).toBeTruthy();
  });

  it('keeps Saturday on its own counter', () => {
    setup(week(1200), { [MON]: '900', [SAT]: '200' });
    expect(screen.getByText('Saturday bids all planned')).toBeTruthy();
    expect(screen.getByText('100 Mon to Fri bids left to plan')).toBeTruthy();
  });

  it('splits evenly over the open days, keeping a posted day', () => {
    const { onBids } = setup(week(1200, { days: [day(MON, { submitted: true, goal: { ...counts, bidsSelf: 150 } })] }), { [MON]: '180' });
    fireEvent.click(screen.getByRole('button', { name: 'Split evenly' }));
    expect(onBids).toHaveBeenCalledWith({ [TUE]: '213', [WED]: '213', '2026-12-17': '212', '2026-12-18': '212', [SAT]: '200' });
    expect(screen.getByText('Mon to Fri bids all planned')).toBeTruthy();
  });

  it('offers no split when no day is open, or there is no goal', () => {
    setup(week(1200), {}, { clock: { today: '2026-12-21', open: false } });
    expect(screen.queryByRole('button', { name: 'Split evenly' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    cleanup();
    setup(week(0, { satGoal: null }));
    expect(screen.queryByRole('button', { name: 'Split evenly' })).toBeNull();
    expect(screen.getAllByRole('textbox').length).toBe(5);
  });

  it('puts the message at the input it is about', () => {
    setup(week(1200), { [TUE]: '1.5' }, { errors: { [TUE]: 'Enter a whole number.' } });
    const bad = input('Tue, Dec 15')!;
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(bad.getAttribute('aria-describedby')!)?.textContent).toBe('Enter a whole number.');
    expect(input('Wed, Dec 16')!.getAttribute('aria-invalid')).toBe('false');
    expect(input('Wed, Dec 16')!.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('WeekTable results', () => {
  it("counts a person's own interviews and a caller's, and totals the week", () => {
    setup(week(1200, { days: [
      day(MON, { done: { ...counts, bidsSelf: 230, interviewsSelf: 1, interviewsCaller: 2 } }),
      day(TUE, { done: { ...counts, bidsSelf: 100, interviewsCaller: 1 } }),
    ] }), { [MON]: '1000', [TUE]: '220' });
    expect(row('Mon, Dec 14').textContent).toContain('Interviews3');
    const total = row('Week').textContent;
    expect(total).toContain('1,220');
    expect(total).toContain('330');
    expect(total).toContain('Interviews4');
  });
});

describe('WeekTable standups', () => {
  const evening = { clock: { today: WED, open: true } };
  const days = [day(MON, { submitted: true }), day(SUN, { logged: true, done: { ...counts, bidsSelf: 12 } })];

  it('offers the missed and the due standup, and links a posted one', () => {
    const { onOpenDay } = setup(week(1200, { days }), {}, evening);
    fireEvent.click(within(row('Wed, Dec 16')).getByRole('button', { name: /^Write standup/ }));
    fireEvent.click(within(row('Tue, Dec 15')).getByRole('button', { name: /^Missed, write it now/ }));
    fireEvent.click(within(row('Mon, Dec 14')).getByRole('button', { name: /^Posted/ }));
    expect(onOpenDay.mock.calls).toEqual([[WED], [TUE], [MON]]);
    expect(row('Thu, Dec 17').textContent).toContain('Upcoming');
  });

  it('says when today opens, and when one was posted late', () => {
    setup(week(1200, { days: [day(MON, { submitted: true, late: true })] }));
    expect(row('Tue, Dec 15').textContent).toContain('Due 6 PM');
    expect(within(row('Tue, Dec 15')).queryByRole('button', { name: /standup/i })).toBeNull();
    expect(within(row('Mon, Dec 14')).getByRole('button', { name: /^Posted late/ })).toBeTruthy();
  });

  it('shows a Sunday with an entry, without a standup status or an input', () => {
    setup(week(1200, { days }), {}, { clock: { today: SUN, open: true } });
    const text = row('Sun, Dec 20').textContent!;
    expect(text).toContain('12');
    expect(text).not.toMatch(/Missed|Due|Upcoming|Posted|Write/);
    expect(input('Sun, Dec 20')).toBeNull();
    cleanup();
    setup(week(1200));
    expect(screen.queryByRole('rowheader', { name: /Sun/ })).toBeNull();
  });

  it('read-only has no action that writes, and still opens a day', () => {
    const { onOpenDay } = setup(week(1200, { days }), { [MON]: '10' }, { ...evening, readOnly: true });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /split evenly|write/i })).toBeNull();
    expect(row('Tue, Dec 15').textContent).toContain('Missed');
    expect(row('Wed, Dec 16').textContent).toContain('Due now');
    expect(screen.queryByText('200')).toBeNull(); // an unplanned day is not shown as its even share
    fireEvent.click(screen.getByRole('button', { name: 'Tue, Dec 15' }));
    expect(onOpenDay).toHaveBeenCalledWith(TUE);
  });
});
