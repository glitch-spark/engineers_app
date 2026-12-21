// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MyWeekInput, WeekPlan } from '../../api/endpoints';
import MyWeek from './MyWeek';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<typeof import('../../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const [MON, TUE, WED, THU, FRI, SAT] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
const week = (over: Partial<WeekPlan> = {}): WeekPlan => ({
  weekStart: MON, exists: true, draft: false, userId: 'u',
  goal: { ...counts, bidsSelf: 1200 }, done: counts,
  routines: [], weeklyGoals: [], progress: {}, recapNotes: '', stages: { self: {}, caller: {} },
  days: [], plansOwnWeek: true, dayBids: {}, satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T01:00:00Z')); // Wednesday 7 PM in Chicago, already Thursday in most of the world
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

const setup = (w = week(), props: Partial<React.ComponentProps<typeof MyWeek>> = {}) => {
  const onSave = vi.fn<(b: MyWeekInput) => Promise<void>>().mockResolvedValue(undefined);
  const onDirtyChange = vi.fn();
  const ui = (next: WeekPlan) => <MyWeek week={next} readOnly={false} onSave={onSave} onOpenDay={vi.fn()} onDirtyChange={onDirtyChange} {...props} />;
  const { rerender } = render(ui(w));
  return { onSave, onDirtyChange, show: (next: WeekPlan) => rerender(ui(next)) };
};
/** A save that ends when told to. */
const slow = (onSave: ReturnType<typeof setup>['onSave']) => {
  let end = { ok: () => {}, fail: () => {} };
  onSave.mockReturnValueOnce(new Promise<void>((ok, fail) => { end = { ok, fail: () => fail(new Error('boom')) }; }));
  return { ok: () => act(async () => end.ok()), fail: () => act(async () => end.fail()) };
};
const LABEL: Record<string, string> = { [MON]: 'Mon, Dec 21', [TUE]: 'Tue, Dec 22', [WED]: 'Wed, Dec 23', [THU]: 'Thu, Dec 24', [FRI]: 'Fri, Dec 25', [SAT]: 'Sat, Dec 26' };
const bid = (d: string) => screen.queryByLabelText(`Bids planned for ${LABEL[d]}`) as HTMLInputElement;
const note = () => screen.getByLabelText("Notes on this week's goals") as HTMLTextAreaElement;
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const save = () => act(async () => { fireEvent.click(button('Save my week')); });

describe('MyWeek saving', () => {
  it('sends the whole day map and the clean note, once', async () => {
    const { onSave, onDirtyChange } = setup(week({ dayBids: { [MON]: 220, [SAT]: 0 } }));
    expect(button('Save my week').disabled).toBe(true);
    type(bid(WED), '150');
    type(note(), '• one\n• two\n• ');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await save();
    expect(onSave.mock.calls).toEqual([[{ dayBids: { [MON]: 220, [WED]: 150, [SAT]: 0 }, recapNotes: 'one\ntwo' }]]);
    expect(toast.success).toHaveBeenCalledWith('Week saved');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(bid(WED).value).toBe('150'); // still there before the week is read again
  });

  it('leaves an untouched empty day out, removes a cleared one, and keeps a typed 0', async () => {
    const { onSave } = setup(week({ dayBids: { [WED]: 100, [THU]: 100 } }));
    type(bid(WED), '');
    type(bid(THU), '0');
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toEqual({ [THU]: 0 });
  });

  it('sends "" when the note is cleared', async () => {
    const { onSave } = setup(week({ recapNotes: 'one' }));
    type(note(), '');
    await save();
    expect(onSave.mock.calls[0][0].recapNotes).toBe('');
  });

  it('two quick saves send one request', async () => {
    const { onSave } = setup();
    const request = slow(onSave);
    type(bid(WED), '150');
    const form = button('Save my week').closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(button('Saving…').getAttribute('aria-busy')).toBe('true');
    await request.ok();
  });

  it('keeps what was typed during a save, a value typed back to the old one included', async () => {
    const { onSave, show } = setup(week({ dayBids: { [WED]: 100 } }));
    const request = slow(onSave);
    type(bid(WED), '150');
    type(note(), '• one');
    await save();
    type(bid(WED), '100');
    type(bid(THU), '70');
    type(note(), '• one\n• more');
    await request.ok();
    show(week({ dayBids: { [WED]: 150 }, recapNotes: 'one' }));
    expect([bid(WED).value, bid(THU).value, note().value]).toEqual(['100', '70', '• one\n• more']);
    await save();
    expect(onSave.mock.calls[1]).toEqual([{ dayBids: { [WED]: 100, [THU]: 70 }, recapNotes: 'one\nmore' }]);
  });

  it('a failed save keeps what was typed and says so', async () => {
    const { onSave, onDirtyChange } = setup();
    const request = slow(onSave);
    type(bid(WED), '150');
    type(note(), '• one');
    await save();
    await request.fail();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect([bid(WED).value, note().value]).toEqual(['150', '• one']);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(button('Save my week').disabled).toBe(false);
  });

  it('saves a plan over the goal, saying so', async () => {
    const { onSave } = setup();
    type(bid(WED), '1100');
    expect(screen.getByText('100 Mon to Fri bids over the goal')).toBeTruthy();
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('MyWeek checks before a save', () => {
  it.each(['1.5', '-1', 'abc', '100000'])('blocks %s with a message at that input', async (value) => {
    const { onSave } = setup();
    type(bid(WED), '10');
    type(bid(FRI), value);
    expect(screen.queryByRole('alert')).toBeNull(); // not while typing the first time
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(bid(FRI));
    expect(document.getElementById(bid(FRI).getAttribute('aria-describedby')!)?.textContent).toBe('Enter whole numbers from 0 to 99,999.');
    expect(bid(WED).getAttribute('aria-invalid')).toBe('false');
    type(bid(FRI), '99999');
    expect(screen.queryByRole('alert')).toBeNull();
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toEqual({ [WED]: 10, [FRI]: 99999 });
  });

  it('blocks a note over 4,000 clean characters without cutting it', async () => {
    const { onSave } = setup();
    type(note(), `• ${'a'.repeat(4001)}`);
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Too long. Keep it to 4,000 characters.');
    expect(document.activeElement).toBe(note());
    expect(note().value.length).toBe(4003);
    type(note(), `• ${'a'.repeat(4000)}`);
    await save();
    expect(onSave.mock.calls[0][0].recapNotes.length).toBe(4000);
  });
});

describe('MyWeek days', () => {
  it('opens today (in Chicago) and later days without a posted standup', () => {
    setup(week({ days: [{ date: THU, logged: true, submitted: true, late: false, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0 }] }));
    expect([MON, TUE, WED, THU, FRI, SAT].map((d) => !!bid(d))).toEqual([false, false, true, false, true, true]);
  });

  it('splits what is left over today and later, keeping past days', async () => {
    const { onSave } = setup(week({ dayBids: { [MON]: 220, [TUE]: 220 } }));
    fireEvent.click(button('Split evenly'));
    expect([WED, THU, FRI, SAT].map((d) => bid(d).value)).toEqual(['187', '187', '186', '200']);
    expect(onSave).not.toHaveBeenCalled();
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toEqual({ [MON]: 220, [TUE]: 220, [WED]: 187, [THU]: 187, [FRI]: 186, [SAT]: 200 });
  });
});

describe('MyWeek splitting twice', () => {
  const shown = () => [WED, THU, FRI, SAT].map((d) => bid(d).value);
  it.each(['', '900'])('splits from the bids on screen (today: "%s", unsaved), so a second click changes nothing', (today) => {
    const { onSave } = setup();
    type(bid(WED), today);
    for (let click = 0; click < 2; click += 1) {
      fireEvent.click(button('Split evenly'));
      expect(shown()).toEqual(['334', '333', '333', '200']);
      expect(screen.getByText('Mon to Fri bids all planned')).toBeTruthy();
    }
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('MyWeek past days', () => {
  it('a split saves 0 for past days without a plan, and shows it', async () => {
    const { onSave } = setup(week({ days: [{ date: MON, logged: true, submitted: true, late: false, goal: { ...counts, bidsSelf: 100 }, done: counts, itemsDone: 0, itemsTotal: 0 }] }));
    fireEvent.click(button('Split evenly'));
    const tuesday = screen.getByRole('button', { name: LABEL[TUE] }).closest('tr')!;
    expect(tuesday.textContent).toContain('Bids planned0');
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toEqual({ [TUE]: 0, [WED]: 300, [THU]: 300, [FRI]: 300, [SAT]: 200 });
  });

  it('an unsaved 0 on a past day gives way to a number stored since', async () => {
    const { onSave, show } = setup();
    fireEvent.click(button('Split evenly'));
    show(week({ dayBids: { [MON]: 220 } }));
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toMatchObject({ [MON]: 220, [TUE]: 0 });
  });

  it('Discard changes takes those zeros back', () => {
    const { onDirtyChange } = setup();
    fireEvent.click(button('Split evenly'));
    fireEvent.click(button('Discard changes'));
    expect(screen.getByRole('button', { name: LABEL[MON] }).closest('tr')!.textContent).toContain('Bids planned–');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('a bad number on a day that has passed since does not block the save', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-24T05:59:30Z')); // Wednesday 11:59 PM in Chicago
    const { onSave } = setup();
    type(bid(WED), 'x');
    type(bid(THU), '50');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(bid(WED)).toBeNull();
    await save();
    expect(onSave.mock.calls[0][0].dayBids).toEqual({ [THU]: 50 });
  });
});

describe('MyWeek clock', () => {
  it('offers the standup when 6 PM comes, without a reload', () => {
    vi.useRealTimers(); // the ones from beforeEach fake the date only
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-23T23:59:30Z')); // 5:59 PM in Chicago
    setup();
    expect(screen.queryByRole('button', { name: /^Write standup/ })).toBeNull();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByRole('button', { name: 'Write standup: Wed, Dec 23' })).toBeTruthy();
  });
});

describe('MyWeek and new data', () => {
  it('keeps unsaved edits, and takes the rest of the new week', async () => {
    const { onSave, show } = setup();
    type(bid(WED), '150');
    type(note(), '• mine');
    show(week({ dayBids: { [WED]: 90, [THU]: 80 }, recapNotes: 'theirs' }));
    expect([bid(WED).value, bid(THU).value, note().value]).toEqual(['150', '80', '• mine']);
    await save();
    expect(onSave.mock.calls[0][0]).toEqual({ dayBids: { [WED]: 150, [THU]: 80 }, recapNotes: 'mine' });
  });

  it('shows the new values when nothing is unsaved, typing undone by hand included', () => {
    const { onDirtyChange, show } = setup(week({ dayBids: { [WED]: 50 } }));
    type(bid(WED), '5');
    type(bid(WED), '50');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    show(week({ dayBids: { [WED]: 90 }, recapNotes: 'theirs' }));
    expect([bid(WED).value, note().value]).toEqual(['90', '• theirs']);
  });

  it('shows data read after a save, even when it differs from what was saved', async () => {
    const { show } = setup();
    type(bid(WED), '150');
    await save();
    show(week({ dayBids: { [WED]: 150 } }));
    show(week()); // cleared from another device
    expect(bid(WED).value).toBe('');
  });

  it("never carries edits to another week or person's plan", () => {
    const { show } = setup();
    type(note(), '• mine');
    show(week({ weekStart: '2026-12-28' }));
    expect(note().value).toBe('');
  });

  it('Discard changes brings the stored values back', () => {
    const { onDirtyChange } = setup(week({ dayBids: { [WED]: 50 }, recapNotes: 'one' }));
    expect(button('Discard changes').disabled).toBe(true);
    type(bid(WED), 'x');
    type(note(), '• one two');
    fireEvent.click(button('Discard changes'));
    expect([bid(WED).value, note().value]).toEqual(['50', '• one']);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});

describe('MyWeek read-only', () => {
  it('shows the note as a list and nothing to edit', () => {
    setup(week({ recapNotes: 'one\ntwo' }), { readOnly: true });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /save|discard|split|write/i })).toBeNull();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['one', 'two']);
  });

  it('says when there is no note', () => {
    setup(week(), { readOnly: true });
    expect(screen.getByText('No notes yet.')).toBeTruthy();
  });
});
