// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig, unstable_serialize } from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import MyHome from './MyHome';

vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()),
  getDayPlan: vi.fn(), getWeekPlan: vi.fn(), putDayProgress: vi.fn(), getDashboardWeek: vi.fn(), getInterviewPipeline: vi.fn(), getNeedsInput: vi.fn(), getDashboardPending: vi.fn(), followUpInterviewStage: vi.fn(), updateInterviewStage: vi.fn(),
}));
const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../../lib/useInterviewTimezone', () => ({ useInterviewTimezone: () => ({ tz: 'America/Chicago' }) }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me', role: auth.role } }) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-11-18T19:00:00-06:00'));
  auth.role = 'staff';
  vi.mocked(api.getNeedsInput).mockResolvedValue({ items: [], counts: {} } as never);
  vi.mocked(api.getWeekPlan).mockResolvedValue({ weekStart: '2026-11-16', recapNotes: '', days: [] } as never);
  vi.mocked(api.getInterviewPipeline).mockResolvedValue({ items: [] } as never);
  vi.mocked(api.getDashboardWeek).mockResolvedValue(week() as never);
  vi.mocked(api.getDashboardPending).mockResolvedValue({ interviews: [], profiles: [], bidders: [], counts: {} } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

const c = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const item = (o: object) => ({ text: 't', kind: 'check', target: null, archived: false, scope: 'routine', result: null, ...o });
const plan = (o: object = {}) => ({
  date: '2026-11-18', exists: true, userId: 'u1', weekSaved: true,
  targets: { ...c, bidsSelf: 80, bidsBidder: 120, interviewsSelf: 1, interviewsCaller: 1 },
  items: [
    item({ id: 'r1', text: 'Bidder Management' }),
    item({ id: 'r2', text: 'Email outreach', kind: 'count', target: 50, result: { done: false, value: 10, target: 50 } }),
  ],
  progress: {}, focus: [], done: { ...c, bidsSelf: 52 }, bidsBidderAuto: 86,
  interviews: { self: 1, caller: 1, stages: { self: {}, caller: {} } },
  notes: '', loggedAt: null, submitted: false, profiles: [], ...o,
});

/** A round of today (Nov 18, Chicago): Acme at 10:00 AM, held and marked completed. */
const iv = (o: object = {}) => ({
  interviewId: 'iv-a', roundId: 'r-a', companyName: 'Acme', profileName: 'Backend profile', stage: 'tech1', status: 'completed', state: 'completed',
  scheduledAt: '2026-11-18T16:00:00Z', endsAt: '2026-11-18T16:45:00Z', rescheduledTo: null,
  who: { kind: 'self', name: null, assigned: false, confirmed: false },
  steps: [{ stage: 'intro', state: 'passed' }, { stage: 'tech1', state: 'today' }], ...o,
});

const DATES = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
/** The week of Nov 16 (today is Wed, Nov 18). */
const week = (o: object = {}) => ({
  week: { start: '2026-11-16', end: '2026-11-21' },
  bids: {
    self: 440, bidder: 494, total: 934, target: 2100, pace: null, percentile: null,
    byDay: DATES.map((date, i) => ({ date, done: [410, 380, 124, 0, 0][i], target: 400, self: 0, bidder: 0 })),
    week: { self: 440, selfTarget: 1000, bidder: 474, bidderTarget: 1000, total: 914, target: 2000 },
  },
  interviews: { done: 3, self: 2, caller: 1, target: 4, pace: null, percentile: null, rounds: [] },
  stages: [], streak: 0, hasWeeklyPlan: true, routines: { done: 0, expected: 0, rows: [] }, weeklyGoals: [], ...o,
});
const head = (name: RegExp) => screen.getByRole('heading', { name }).parentElement?.textContent;

let cache = new Map<string, unknown>();
let unmountCard = () => {};
function setup(p: object) {
  cache = new Map();
  vi.mocked(api.getDayPlan).mockResolvedValue(p as never);
  vi.mocked(api.putDayProgress).mockResolvedValue(p as never);
  const ui = (card: boolean) => (
    <SWRConfig value={{ provider: () => cache as never }}>
      <MemoryRouter>{card && <MyHome />}</MemoryRouter>
    </SWRConfig>
  );
  const { rerender } = render(ui(true));
  unmountCard = () => rerender(ui(false)); // keep the SWR provider, drop only the card (as navigating away does)
}

describe('MyHome', () => {
  it('ticking a routine saves a draft once after the pause', async () => {
    setup(plan());
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    await act(async () => { vi.advanceTimersByTime(799); });
    expect(api.putDayProgress).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-18', { results: { r1: { done: true, value: null } } });
  });

  it('debounces and reverts on failure', async () => {
    setup(plan());
    const input = (await screen.findByLabelText('Email outreach')) as HTMLInputElement;
    vi.mocked(api.putDayProgress).mockRejectedValueOnce(new Error('boom'));
    fireEvent.change(input, { target: { value: '3' } });
    await act(async () => { vi.advanceTimersByTime(300); });
    fireEvent.change(input, { target: { value: '31' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r2: { done: false, value: 31 } } });
    expect(input.value).toBe('10');
    // The failure is announced on the row (an alert) and in the autosave status line.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Couldn.t save Email outreach/);
    const line = screen.getByText(/^Couldn't save/);
    expect([line.getAttribute('role'), line.textContent]).toEqual(['status', "Couldn't save · Retry"]);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await act(async () => {});
    expect(api.putDayProgress).toHaveBeenCalledTimes(2);
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r2: { done: false, value: 31 } } });
  });

  it('read-only without a saved week', async () => {
    setup(plan({ weekSaved: false }));
    expect(((await screen.findByLabelText('Bidder Management')) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('No goal for this week yet. Your admin sets it.')).toBeTruthy(); // the same words as on Plans
  });

  it('keeps archived routines only with a result, and disables them', async () => {
    setup(plan({ items: [
      item({ id: 'a1', text: 'Old with result', archived: true, result: { done: false, value: null, target: null } }),
      item({ id: 'a2', text: 'Old without result', archived: true }),
    ] }));
    expect(((await screen.findByLabelText(/Old with result/)) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText('Old without result')).toBeNull();
  });

  it('flushes a pending edit on unmount', async () => {
    setup(plan());
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    unmountCard();
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-18', { results: { r1: { done: true, value: null } } });
  });

  it('unmount flush refreshes the Daily plan cache with the saved plan', async () => {
    setup(plan());
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    const saved = plan({ notes: 'fresh' });
    vi.mocked(api.putDayProgress).mockResolvedValue(saved as never);
    unmountCard();
    await act(async () => {});
    const entry = cache.get(unstable_serialize(['day-plan', '2026-11-18', 'me'])) as { data: unknown } | undefined;
    expect(entry?.data).toBe(saved);
  });

  it('a failed unmount flush says so in a toast: the edit is never lost silently', async () => {
    const toast = vi.spyOn(notify, 'error').mockImplementation(() => '');
    setup(plan());
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    vi.mocked(api.putDayProgress).mockRejectedValue(new Error('boom'));
    unmountCard();
    await act(async () => {});
    expect(toast).toHaveBeenCalledWith(expect.any(Error), "Couldn't save your last change on Home");
    toast.mockRestore();
  });

  it('says Saving… then Saved in one status line while an edit autosaves', async () => {
    setup(plan());
    let answer: (v: unknown) => void = () => {};
    vi.mocked(api.putDayProgress).mockImplementation(() => new Promise((r) => { answer = r; }) as never);
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    const line = screen.getByText('Saving…');
    expect(line.getAttribute('role')).toBe('status');
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(line.textContent).toBe('Saving…');
    await act(async () => answer(plan()));
    expect(line.textContent).toBe('Saved');
  });

  it('saves one after another, so an older answer never overwrites a newer tick', async () => {
    setup(plan());
    const answers: ((v: unknown) => void)[] = [];
    vi.mocked(api.putDayProgress).mockImplementation(() => new Promise((r) => { answers.push(r); }) as never);
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    await act(async () => { vi.advanceTimersByTime(800); });
    fireEvent.change(screen.getByLabelText('Email outreach'), { target: { value: '20' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    // The second save waits for the first answer.
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    await act(async () => answers[0](plan()));
    await waitFor(() => expect(api.putDayProgress).toHaveBeenCalledTimes(2));
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r2: { done: false, value: 20 } } });
  });

  it('Today waits for the pending read, so its follow-up rows never push the rows down', async () => {
    let answer: (v: unknown) => void = () => {};
    vi.mocked(api.getDashboardPending).mockImplementation(() => new Promise((r) => { answer = r; }) as never);
    setup(plan());
    await waitFor(() => expect(api.getDayPlan).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByLabelText('Bidder Management')).toBeNull();
    expect(screen.getByText('Loading today…')).toBeTruthy();
    await act(async () => answer({ interviews: [], profiles: [], bidders: [], counts: {} }));
    expect(await screen.findByLabelText('Bidder Management')).toBeTruthy();
  });

  it('refetches the week and the pending items after a save', async () => {
    setup(plan());
    fireEvent.click(await screen.findByLabelText('Bidder Management'));
    await act(async () => { vi.advanceTimersByTime(800); });
    await waitFor(() => expect(api.getDashboardWeek).toHaveBeenCalledTimes(2));
    expect(api.getDashboardWeek).toHaveBeenCalledWith({ today: '2026-11-18' });
    expect(api.getDashboardPending).toHaveBeenCalledTimes(2);
    expect(api.getDayPlan).toHaveBeenCalledTimes(1); // the save's answer is the day
  });

  it("the autosave line's Retry sends every failed save again", async () => {
    setup(plan());
    const input = (await screen.findByLabelText('Email outreach')) as HTMLInputElement;
    vi.mocked(api.putDayProgress).mockRejectedValueOnce(new Error('boom'));
    fireEvent.change(input, { target: { value: '31' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    const line = await screen.findByText(/^Couldn't save/);
    fireEvent.click(within(line).getByRole('button', { name: 'Retry' }));
    await act(async () => {});
    expect(api.putDayProgress).toHaveBeenCalledTimes(2);
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r2: { done: false, value: 31 } } });
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
  });

  it('shows a skeleton while loading and a retry on error', async () => {
    vi.mocked(api.getDayPlan).mockRejectedValue(new Error('boom'));
    cache = new Map();
    render(
      <SWRConfig value={{ provider: () => cache as never, shouldRetryOnError: false }}>
        <MemoryRouter><MyHome /></MemoryRouter>
      </SWRConfig>,
    );
    expect(document.querySelector('.skeleton')).toBeTruthy();
    expect(await screen.findByText(/Couldn.t load today/)).toBeTruthy();
    vi.mocked(api.getDayPlan).mockResolvedValue(plan() as never);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect((await screen.findByRole('group', { name: 'Bids' })).textContent).toContain('138 of 200 (pace)self 52 / 80 · bidder 86 / 120');
  });

  it('has no chips and no update links', async () => {
    setup(plan());
    await screen.findByLabelText('Bidder Management');
    expect(screen.queryByText(/· auto/)).toBeNull();
    expect(screen.queryByText('Write my update')).toBeNull();
    expect(screen.queryByText('edit')).toBeNull();
  });

  const goals = () => plan({
    items: [
      item({ id: 'r1', text: 'Routine A', result: { done: true, value: null, target: null } }),
      item({ id: 'r2', text: 'Routine B' }),
      item({ id: 'r3', text: 'Routine C' }),
      item({ id: 'g1', text: 'Goal one', scope: 'goal' }),
      item({ id: 'g2', text: 'Goal two', scope: 'goal' }),
    ],
    focus: ['g1'],
    progress: {
      g1: { value: 0, done: false, target: null, doneOn: null },
      g2: { value: 0, done: false, target: null, doneOn: null },
    },
  });

  it('lists every weekly goal, not only focus', async () => {
    setup(goals());
    expect(await screen.findByLabelText(/Goal one/)).toBeTruthy();
    expect(screen.getByLabelText(/Goal two/)).toBeTruthy();
  });

  it('the headers count: today the rows with a box and what is left, the week its goals and the days left', async () => {
    setup(goals());
    await screen.findByLabelText(/Goal one/);
    // The Bids row (under its target) and the three routines; the old response has no Interviews box.
    expect(head(/^Today/)).toBe('Today · Wed, Nov 181 of 4 done · 3 to go');
    expect(head(/^This week/)).toBe('This week · Nov 16 – Nov 210 of 2 done · 4 days left');
    expect(screen.getByText('Weekly to-dos').parentElement?.textContent).toBe('Weekly to-dos · 0 of 2 done');
  });

  it('with no to-dos: only the bid and interview cards, no "Weekly to-dos" heading and no empty list', async () => {
    setup(plan({ items: [] }));
    await screen.findByRole('heading', { name: /^This week/ });
    expect(screen.queryByText(/to-dos/i)).toBeNull();
    expect(screen.queryByRole('list', { name: 'Weekly to-dos' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Daily' })).toBeNull(); // no follow-up and no routine: no list at all
    for (const list of screen.queryAllByRole('list')) expect(list.children.length).toBeGreaterThan(0);
    expect(head(/^Today/)).not.toMatch(/0 of 0/);
  });

  it('This week: the read-only table sits above the weekly goals', async () => {
    setup(goals());
    const table = await screen.findByRole('table', { name: 'This week' });
    expect(within(table).getByRole('rowheader', { name: 'Bids' })).toBeTruthy();
    const goal = screen.getByLabelText(/Goal one/);
    expect(table.compareDocumentPosition(goal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(table.closest('section')).toBe(goal.closest('section'));
    expect(screen.queryByRole('radio')).toBeNull(); // no Week / Day picker
    expect(screen.queryByText(/This month/)).toBeNull();
  });

  it('a week that cannot be read: a retry in its card, today and the goals still work', async () => {
    vi.mocked(api.getDashboardWeek).mockRejectedValue(new Error('boom'));
    cache = new Map();
    vi.mocked(api.getDayPlan).mockResolvedValue(goals() as never);
    render(
      <SWRConfig value={{ provider: () => cache as never, shouldRetryOnError: false }}>
        <MemoryRouter><MyHome /></MemoryRouter>
      </SWRConfig>,
    );
    expect(await screen.findByText(/Couldn.t load this week/)).toBeTruthy();
    expect(screen.getByLabelText(/Goal one/)).toBeTruthy();
    expect(head(/^This week/)).toContain('This week · Nov 16 – Nov 21');
    expect(screen.queryByText(/this week \d/)).toBeNull();
    vi.mocked(api.getDashboardWeek).mockResolvedValue(week() as never);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'This week' })).toBeTruthy();
  });

  it('unticks a goal done on an earlier day on that day', async () => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.progress.g1 = { value: 0, done: true, target: null, doneOn: '2026-11-16' };
    setup(p);
    await screen.findByLabelText(/Goal one/);
    expect(head(/^This week/)).toContain('1 of 2 done');
    expect(screen.getByText('done Mon')).toBeTruthy();
    const box = screen.getByLabelText(/Goal one/) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await act(async () => {});
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-16', { results: { g1: { done: false } } });
  });

  const logGoal = (progress: object) => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[]; profiles: unknown[] };
    p.items[3] = item({ id: 'g1', text: 'Profile review', scope: 'goal', kind: 'log' }) as never;
    p.progress.g1 = progress;
    p.profiles = [{ id: 'p1', name: 'Anna', region: null, archived: false }] as never;
    return p;
  };

  it('a log draft save drops blank rows and trims notes', async () => {
    setup(logGoal({ value: 0, done: false, target: null, doneOn: null }));
    await screen.findByText('Profile review');
    fireEvent.click(screen.getByRole('button', { name: /add profile/i }));
    fireEvent.change(screen.getByLabelText('What changed 1'), { target: { value: ' New title ' } });
    fireEvent.click(screen.getByRole('button', { name: /add profile/i }));
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', {
      results: { g1: { done: true, value: null, entries: [{ profileId: 'p1', note: 'New title' }] } },
    });
  });

  it('editing a log goal done on an earlier day saves today and never un-ticks', async () => {
    setup(logGoal({ value: 0, done: true, target: null, doneOn: '2026-11-16' }));
    await screen.findByText('Profile review');
    expect(screen.getByText('done Mon')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /add profile/i }));
    fireEvent.change(screen.getByLabelText('What changed 1'), { target: { value: 'Retitled' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-18', {
      results: { g1: { done: true, value: null, entries: [{ profileId: 'p1', note: 'Retitled' }] } },
    });
  });

  const textChoice = (progress: object = {}) => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.items[3] = item({ id: 'g1', text: 'Mood', scope: 'goal', kind: 'choice', options: ['Good', 'Bad'] }) as never;
    p.items.push(item({ id: 'r9', text: 'Blockers', kind: 'text', options: [] }));
    p.progress.g1 = progress;
    return p;
  };

  it('a half-typed text answer is saved by the debounce, trimmed', async () => {
    setup(textChoice({ value: 0, done: false, target: null, doneOn: null }));
    await screen.findByText('Blockers');
    fireEvent.change(screen.getByLabelText('Blockers answer'), { target: { value: 'waiting' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-18', { results: { r9: { done: true, value: null, text: 'waiting' } } });
  });

  it('a text answer saved with a trailing space keeps the space while typing on', async () => {
    setup(textChoice({ value: 0, done: false, target: null, doneOn: null }));
    await screen.findByText('Blockers');
    const box = () => screen.getByLabelText('Blockers answer') as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: 'hello ' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r9: { done: true, value: null, text: 'hello ' } } });
    expect(box().value).toBe('hello ');
    fireEvent.change(box(), { target: { value: 'hello world' } });
    expect(box().value).toBe('hello world');
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-18', { results: { r9: { done: true, value: null, text: 'hello world' } } });
  });

  it('a choice goal done on an earlier day saves today and never un-ticks', async () => {
    setup(textChoice({ value: 1, done: true, target: null, doneOn: '2026-11-16' }));
    await screen.findByText('Mood');
    fireEvent.click(screen.getByRole('button', { name: 'Bad' }));
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    expect(api.putDayProgress).toHaveBeenCalledWith('2026-11-18', { results: { g1: { done: true, value: null, choice: 'Bad' } } });
  });

  it('a log goal met by the week keeps the typed entries', async () => {
    setup(logGoal({ value: 0, done: true, target: null, doneOn: null }));
    await screen.findByText('Profile review');
    fireEvent.click(screen.getByRole('button', { name: /add profile/i }));
    fireEvent.change(screen.getByLabelText('What changed 1'), { target: { value: 'Note' } });
    await act(async () => { vi.advanceTimersByTime(800); });
    const [day, body] = vi.mocked(api.putDayProgress).mock.calls[0] as unknown as [string, { results: Record<string, { entries: unknown }> }];
    expect(day).toBe('2026-11-18');
    expect(body.results.g1.entries).toEqual([{ profileId: 'p1', note: 'Note' }]);
  });

  it('retries a failed untick', async () => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.progress.g1 = { value: 0, done: true, target: null, doneOn: '2026-11-16' };
    setup(p);
    vi.mocked(api.putDayProgress).mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(await screen.findByLabelText(/Goal one/));
    await act(async () => {});
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await act(async () => {});
    expect(api.putDayProgress).toHaveBeenCalledTimes(2);
    expect(api.putDayProgress).toHaveBeenLastCalledWith('2026-11-16', { results: { g1: { done: false } } });
  });

  it("weekly count goal shows today's box and week total", async () => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.items[3] = item({ id: 'g1', text: 'Contact', scope: 'goal', kind: 'count', target: 250 }) as never;
    p.progress.g1 = { value: 140, done: false, target: 250, doneOn: null };
    setup(p);
    expect(await screen.findByLabelText('Contact')).toBeTruthy();
    expect(screen.getByText('140 / 250 this week')).toBeTruthy();
    expect(screen.queryByText('/ 250')).toBeNull(); // the week line carries the target
  });

  it('goal done by week total shows ticked and locked', async () => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.items[3] = item({ id: 'g1', text: 'Contact', scope: 'goal', kind: 'count', target: 250 }) as never;
    p.progress.g1 = { value: 250, done: true, target: 250, doneOn: null };
    setup(p);
    const box = (await screen.findByLabelText('Contact done')) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
    expect((screen.getByLabelText('Contact') as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText('week target met')).toBeTruthy();
    expect(head(/^This week/)).toContain('1 of 2 done');
  });

  it('shows the un-tick immediately and locks the box while saving', async () => {
    const p = goals() as ReturnType<typeof goals> & { progress: Record<string, unknown>; items: unknown[] };
    p.progress.g1 = { value: 0, done: true, target: null, doneOn: '2026-11-16' };
    setup(p);
    let release = () => {};
    vi.mocked(api.putDayProgress).mockReturnValue(new Promise((r) => { release = () => r(p as never); }));
    const box = (await screen.findByLabelText(/Goal one/)) as HTMLInputElement;
    fireEvent.click(box);
    await act(async () => {});
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(api.putDayProgress).toHaveBeenCalledTimes(1);
    await act(async () => { release(); });
  });

  it('Saturday\'s bid target is its goal share: no "(pace)"', async () => {
    vi.setSystemTime(new Date('2026-11-21T12:00:00-06:00'));
    setup(plan({ date: '2026-11-21', targets: { ...c, bidsSelf: 100 } }));
    const bids = await screen.findByRole('group', { name: 'Bids' });
    expect(bids.textContent).toContain('138 of 100self');
    expect(bids.textContent).not.toContain('pace');
  });

  it('sunday: no days left', async () => {
    vi.setSystemTime(new Date('2026-11-22T10:00:00-06:00'));
    setup(goals());
    await screen.findByLabelText(/Goal one/);
    expect(head(/^This week/)).toBe('This week · Nov 16 – Nov 210 of 2 done');
    expect(screen.queryByText(/days left|last day/)).toBeNull();
  });

  it('saturday: last day', async () => {
    vi.setSystemTime(new Date('2026-11-21T10:00:00-06:00'));
    setup(goals());
    await screen.findByLabelText(/Goal one/);
    expect(head(/^This week/)).toBe('This week · Nov 16 – Nov 210 of 2 done · last day');
  });
});

describe("MyHome seen by an admin (the person's view)", () => {
  it('reads that person, shows their to-dos read-only and leaves following up to them', async () => {
    auth.role = 'admin';
    vi.mocked(api.getDashboardPending).mockResolvedValue({
      interviews: [{ interviewId: 'iv-f', roundId: 'r-f', companyName: 'Acme', profileName: null, ownerId: 'u2', ownerName: 'Puma', stage: 'intro',
        status: 'completed', scheduledAt: '2026-11-09T16:00:00Z', endsAt: '2026-11-09T17:00:00Z', need: 'follow_up' }],
      profiles: [], bidders: [], counts: {},
    } as never);
    cache = new Map();
    vi.mocked(api.getDayPlan).mockResolvedValue(plan() as never);
    render(<SWRConfig value={{ provider: () => cache as never }}><MemoryRouter><MyHome userId="u2" /></MemoryRouter></SWRConfig>);
    const routine = (await screen.findByLabelText('Bidder Management')) as HTMLInputElement;
    expect(routine.disabled).toBe(true);
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-11-18', 'u2');
    expect(api.getDashboardWeek).toHaveBeenCalledWith({ today: '2026-11-18', userId: 'u2' });
    expect(api.getDashboardPending).toHaveBeenCalledWith('u2');
    // the admin's own-rounds guard does not hide the person's follow-up; its box is theirs to tick
    expect(((await screen.findByRole('checkbox', { name: 'I followed up with Acme' })) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('link', { name: /Set this week/ })).toBeNull();
  });
});

describe('MyHome: Interview pipeline', () => {
  const pipe = (o: object) => ({
    interviewId: 'p1', companyName: 'Trellix', profileName: null, stage: 'intro', at: '2026-11-23T16:00:00Z', upcoming: true,
    status: 'scheduled', days: null, followedUpAt: null, ...o,
  });
  const block = () => screen.findByRole('region', { name: 'Interview pipeline' });

  it('is the last block, folded to one line that counts each group, and opens to the grouped table', async () => {
    vi.mocked(api.getInterviewPipeline).mockResolvedValue({ items: [
      pipe({}), pipe({ interviewId: 'p2', companyName: 'HackerOne' }),
      pipe({ interviewId: 'p3', companyName: 'Wiz', status: 'waiting', upcoming: false, at: '2026-11-17T16:00:00Z' }),
      pipe({ interviewId: 'p4', companyName: 'Reach', status: 'no_result', upcoming: false, at: '2026-11-03T16:00:00Z', days: 15 }),
    ] } as never);
    setup(plan());
    const box = await block();
    const fold = within(box).getByRole('button', { name: /Interview pipeline/ });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(box.textContent).toContain('4 open');
    expect(box.textContent).toContain('2 scheduled · 1 waiting · 1 no result');
    expect(within(box).queryByRole('table')).toBeNull();
    fireEvent.click(fold);
    const table = within(box).getByRole('table', { name: 'Pipeline' });
    expect(within(table).getByRole('link', { name: 'Trellix' }).getAttribute('href')).toBe('/interviews?panel=p1');
    expect(within(table).getByRole('button', { name: /Waiting for a result \(1\)/ })).toBeTruthy();
    const week = screen.getByRole('heading', { name: /^This week/ });
    expect(week.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is left out with nothing open; a failed read says so with Retry instead of vanishing', async () => {
    setup(plan());
    await screen.findByRole('heading', { name: /^This week/ });
    await waitFor(() => expect(api.getInterviewPipeline).toHaveBeenCalled());
    expect(screen.queryByText(/Interview pipeline/)).toBeNull();
    cleanup();
    vi.mocked(api.getInterviewPipeline).mockRejectedValueOnce(new Error('down'));
    setup(plan());
    await screen.findByRole('heading', { name: /^This week/ });
    const alert = (await screen.findByText(/Couldn't load the interview pipeline/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load the interview pipeline/)).toBeNull());
  });
});

describe("MyHome read-only: a teammate reading someone's Home", () => {
  it('shows their rounds and pending items with no buttons to answer, and their to-dos disabled', async () => {
    auth.role = 'staff';
    vi.mocked(api.getDashboardPending).mockResolvedValue({
      interviews: [{ interviewId: 'iv-f', roundId: 'r-f', companyName: 'Acme', profileName: null, ownerId: 'u2', ownerName: 'Puma',
        stage: 'intro', status: 'rejected', scheduledAt: '2026-11-09T16:00:00Z', endsAt: '2026-11-09T17:00:00Z', need: 'reason' }],
      profiles: [], bidders: [], counts: {},
    } as never);
    vi.mocked(api.getDayPlan).mockResolvedValue(plan({
      todayInterviews: [iv({ interviewId: 'iv-b', roundId: 'r-b', companyName: 'Globex', status: 'scheduled', state: 'unmarked',
        scheduledAt: '2026-11-18T14:30:00Z', endsAt: '2026-11-18T14:55:00Z', steps: [{ stage: 'intro', state: 'today' }] })],
      interviewsMarked: { marked: 0, total: 1 },
    }) as never);
    render(<SWRConfig value={{ provider: () => new Map() }}><MemoryRouter><MyHome userId="u2" readOnly /></MemoryRouter></SWRConfig>);
    const [round] = within(await screen.findByRole('list', { name: "Today's interviews" })).getAllByRole('listitem');
    expect(round.textContent).toContain('Globex');
    expect(within(round).queryByRole('button')).toBeNull(); // the round is theirs to answer
    fireEvent.click(await screen.findByRole('button', { name: /^Waiting on them/ }));
    const pending = await screen.findByRole('list', { name: 'Interviews' });
    expect(pending.textContent).toContain('Acme');
    expect(within(pending).queryByRole('button')).toBeNull();
    expect(((await screen.findByLabelText('Bidder Management')) as HTMLInputElement).disabled).toBe(true);
    expect(api.getDashboardPending).toHaveBeenCalledWith('u2');
  });
});

describe("MyHome as the admin's view of a person", () => {
  const followUp = { interviewId: 'iv-f', roundId: 'r-f', companyName: 'Acme', profileName: null, ownerId: 'u2', ownerName: 'Puma', stage: 'intro',
    status: 'completed', scheduledAt: '2026-11-09T16:00:00Z', endsAt: '2026-11-09T17:00:00Z', need: 'follow_up' };
  const show = (day?: string, p: object = plan()) => {
    auth.role = 'admin';
    vi.mocked(api.getDashboardPending).mockResolvedValue({ interviews: [followUp], profiles: [], bidders: [], counts: {} } as never);
    vi.mocked(api.getDayPlan).mockResolvedValue(p as never);
    render(<SWRConfig value={{ provider: () => new Map() }}><MemoryRouter><MyHome userId="u2" day={day} /></MemoryRouter></SWRConfig>);
  };

  it('today: the follow-up is a row of the day block, not of Pending', async () => {
    show(undefined, plan({ todayInterviews: [], interviewsMarked: { marked: 0, total: 0 } }));
    expect(await screen.findByRole('heading', { name: 'Today · Wed, Nov 18' })).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: 'I followed up with Acme' })).toBeTruthy();
    expect(screen.queryByText(/Waiting on/)).toBeNull(); // the follow-up was its only row
  });

  it('a past day: read for that day and its week, read-only, with the follow-up back in Waiting on them and no result buttons', async () => {
    const ended = iv({ roundId: 'r-old', state: 'unmarked', status: 'scheduled', scheduledAt: '2026-11-10T16:00:00Z', endsAt: '2026-11-10T16:45:00Z' });
    show('2026-11-10', plan({ date: '2026-11-10', todayInterviews: [ended], interviewsMarked: { marked: 0, total: 1 } }));
    expect(await screen.findByRole('heading', { name: 'Tue, Nov 10' })).toBeTruthy();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-11-10', 'u2');
    expect(api.getDashboardWeek).toHaveBeenCalledWith({ today: '2026-11-18', userId: 'u2', weekOf: '2026-11-10' });
    expect(((await screen.findByLabelText('Bidder Management')) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('checkbox', { name: /I followed up/ })).toBeNull();
    const rounds = screen.getByRole('list', { name: "Today's interviews" });
    expect(within(rounds).queryByRole('button', { name: 'Passed' })).toBeNull(); // the old round is listed, not answered here
    expect(within(rounds).getByText(/Acme/)).toBeTruthy();
    const pending = await screen.findByRole('group', { name: /^Waiting on them/ });
    fireEvent.click(within(pending).getAllByRole('button')[0]);
    expect(within(pending).getByText('Follow-up due')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /^Week · / })).toBeTruthy();
  });
});

describe('MyHome: the Bids and Interviews cards', () => {
  const daily = () => screen.findByRole('list', { name: 'Daily' });
  /** A card: Bids or Interviews, with its self-ticking box. */
  const rowOf = async (name: 'Bids' | 'Interviews') => screen.findByRole('group', { name });
  const regions = async () => {
    fireEvent.click(within(await rowOf('Bids')).getByRole('button', { name: 'by location' }));
    return screen.getByRole('table', { name: 'Bids by location' });
  };
  const AUTO_BIDS = 'Bids target reached — ticks itself';
  const AUTO_INTERVIEWS = "Today's interviews all marked — ticks itself";
  const DONE = "All done for today. You're good to go.";

  it('Bids under the target: total of the pace target, self and bidder against theirs, a bar, and an unticked box that says it ticks itself', async () => {
    setup(plan({ targets: { ...c, bidsSelf: 80, bidsBidder: 195 }, done: { ...c, bidsSelf: 38 }, bidsBidderAuto: 86 }));
    const row = await rowOf('Bids');
    expect(row.textContent).toContain('Bids todayticks itself124 of 275 (pace)self 38 / 80 · bidder 86 / 195');
    expect(within(row).getByText('124').className).toContain('amber');
    const box = within(row).getByRole('checkbox', { name: AUTO_BIDS }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(within(row).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('45');
    expect(await within(await rowOf('Interviews')).findByText(/This week/)).toBeTruthy();
  });

  it('Bids ticks itself at the target', async () => {
    setup(plan({ targets: { ...c, bidsSelf: 100 }, done: { ...c, bidsSelf: 60 }, bidsBidderAuto: 45 }));
    const row = await rowOf('Bids');
    expect(row.textContent).toContain('105 of 100 (pace)self 60 / 100 · bidder 45');
    expect(within(row).getByText('105').className).toContain('emerald');
    expect((within(row).getByRole('checkbox', { name: AUTO_BIDS }) as HTMLInputElement).checked).toBe(true);
  });

  it('Bids without a target: the counts alone, no box and no "ticks itself": nothing to reach', async () => {
    setup(plan({ targets: { ...c } }));
    const row = await rowOf('Bids');
    expect(row.textContent).toContain('138 · no targetself 52 · bidder 86');
    expect(row.textContent).not.toContain(' of 0');
    expect(row.textContent).not.toContain('ticks itself');
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(within(row).queryByRole('progressbar')).toBeNull();
  });

  it("Bids use the day's totals when the server sends them (the pace targets)", async () => {
    setup(plan({ bidsTotals: { self: 60, selfTarget: 50, bidder: 85, bidderTarget: null, total: 145, target: 150 } }));
    expect((await rowOf('Bids')).textContent).toContain('145 of 150 (pace)self 60 / 50 · bidder 85');
    expect((await rowOf('Bids')).textContent).not.toContain('approved'); // an older server: no split
  });

  it('Bids show the bidder split into approved and pending', async () => {
    setup(plan({
      bidsTotals: { self: 0, selfTarget: 200, bidder: 107, bidderApproved: 95, bidderPending: 12, bidderTarget: 200, total: 107, target: 400 },
      bidsByRegion: [{ region: 'US', self: 0, selfTarget: null, bidder: 107, bidderApproved: 95, bidderPending: 12, total: 107 }],
    }));
    expect((await rowOf('Bids')).textContent).toContain('bidder 107 / 200 (95 approved · 12 pending)');
    expect(within(await regions()).getAllByRole('row')[1].children[2].textContent).toBe('107 (95 ✓ · 12 pending)');
  });

  it('Bids split: nothing pending shows approved only; all pending keeps both; no bids no split', async () => {
    setup(plan({ bidsTotals: { self: 0, selfTarget: null, bidder: 9, bidderApproved: 9, bidderPending: 0, bidderTarget: null, total: 9, target: null } }));
    expect((await rowOf('Bids')).textContent).toContain('bidder 9 (9 approved)');
    cleanup();
    setup(plan({ bidsTotals: { self: 0, selfTarget: null, bidder: 5, bidderApproved: 0, bidderPending: 5, bidderTarget: null, total: 5, target: null } }));
    expect((await rowOf('Bids')).textContent).toContain('bidder 5 (0 approved · 5 pending)');
    cleanup();
    setup(plan({ bidsTotals: { self: 3, selfTarget: null, bidder: 0, bidderApproved: 0, bidderPending: 0, bidderTarget: null, total: 3, target: null } }));
    expect((await rowOf('Bids')).textContent).not.toContain('approved');
  });

  it('the week line: bids and interviews against the week, falling back to the whole-week count on an older server', async () => {
    setup(plan());
    expect((await within(await rowOf('Interviews')).findByText(/This week/)).textContent).toBe('This week 914 of 2,000 bids · 3 of 4 interviews · 4 days left');
    cleanup();
    const w = week();
    vi.mocked(api.getDashboardWeek).mockResolvedValue(week({
      bids: { ...w.bids, week: undefined, byDay: undefined }, interviews: { ...w.interviews, target: null, rounds: undefined },
    }) as never);
    setup(plan({ todayInterviews: [], interviewsMarked: { marked: 0, total: 0 } }));
    expect((await within(await rowOf('Interviews')).findByText(/This week/)).textContent).toBe('This week 934 of 2,100 bids · 3 interviews · 4 days left');
    expect(screen.queryByRole('table')).toBeNull(); // no days: no week table
  });

  it('the location table opens from the bids card whenever the day has a location', async () => {
    const us = { region: 'US', self: 60, selfTarget: 50, bidder: 85, total: 145 };
    setup(plan({ bidsByRegion: [us, { region: 'EU', self: 22, selfTarget: 30, bidder: 35, total: 57 }, { region: 'Latam', self: 10, selfTarget: null, bidder: 0, total: 10 }] }));
    expect(screen.queryByRole('table', { name: 'Bids by location' })).toBeNull(); // folded at first
    const table = await regions();
    expect(within(await rowOf('Bids')).getByRole('button', { name: 'by location' }).getAttribute('aria-expanded')).toBe('true');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Location', 'Self', 'Bidder', 'Total']);
    expect(within(table).getAllByRole('row').slice(1).map((r) => [...r.children].map((x) => x.textContent))).toEqual([
      ['US', '60 / 50', '85', '145'], ['EU', '22 / 30', '35', '57'], ['Latam', '10', '0', '10'],
    ]);
    expect(within(table).getByText('22 / 30').className).toContain('amber');
    expect(within(table).getByText('60 / 50').className).not.toContain('amber');
    cleanup();
    setup(plan({ bidsByRegion: [us] })); // one location: still there
    expect(within(await regions()).getAllByRole('row')).toHaveLength(2);
    cleanup();
    setup(plan({ bidsByRegion: [] }));
    expect(within(await rowOf('Bids')).queryByRole('button', { name: 'by location' })).toBeNull();
  });

  it('Interviews with none today: says so, with no box', async () => {
    setup(plan({ todayInterviews: [], interviewsMarked: { marked: 0, total: 0 } }));
    const row = await rowOf('Interviews');
    expect(row.textContent).toContain('Interviews todaynone today');
    expect(row.textContent).not.toContain('ticks itself');
    expect(within(row).queryByRole('checkbox')).toBeNull();
  });

  it('Interviews partly marked: unticked, with who takes them', async () => {
    setup(plan({
      todayInterviews: [iv(), iv({ roundId: 'r-b', state: 'unmarked', status: 'scheduled', who: { kind: 'caller', name: 'Sam', assigned: true, confirmed: true } })],
      interviewsMarked: { marked: 1, total: 2 },
    }));
    const row = await rowOf('Interviews');
    expect(row.textContent).toContain('1 of 2 markedself 1 · caller 1');
    const box = within(row).getByRole('checkbox', { name: AUTO_INTERVIEWS }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
  });

  it('Interviews all marked: ticked', async () => {
    setup(plan({ todayInterviews: [iv(), iv({ roundId: 'r-b', state: 'passed', status: 'passed' })], interviewsMarked: { marked: 2, total: 2 } }));
    const row = await rowOf('Interviews');
    expect(row.textContent).toContain('2 of 2 markedself 2 · caller 0');
    expect((within(row).getByRole('checkbox', { name: AUTO_INTERVIEWS }) as HTMLInputElement).checked).toBe(true);
  });

  it('Interviews with one still to come is not ticked, whatever the marked count says', async () => {
    setup(plan({
      todayInterviews: [iv(), iv({ roundId: 'r-c', state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T03:00:00Z', endsAt: '2026-11-19T03:45:00Z' })],
      interviewsMarked: { marked: 2, total: 2 },
    }));
    const row = await rowOf('Interviews');
    expect((within(row).getByRole('checkbox', { name: AUTO_INTERVIEWS }) as HTMLInputElement).checked).toBe(false);
  });

  it('the heading counts every row with a box, the two that tick themselves included, and what is left', async () => {
    setup(plan({
      targets: { ...c, bidsSelf: 100 }, done: { ...c, bidsSelf: 100 }, bidsBidderAuto: 0,
      todayInterviews: [iv()], interviewsMarked: { marked: 1, total: 1 },
      items: [item({ id: 'r1', text: 'A', result: { done: true, value: null, target: null } }), item({ id: 'r2', text: 'B' }), item({ id: 'r3', text: 'C' })],
    }));
    await daily();
    expect(head(/^Today/)).toBe('Today · Wed, Nov 183 of 5 done · 2 to go');
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it('no bids target and no round today are left out of the count', async () => {
    setup(plan({ targets: { ...c }, todayInterviews: [], interviewsMarked: { marked: 0, total: 0 } }));
    await daily();
    expect(head(/^Today/)).toBe('Today · Wed, Nov 180 of 2 done · 2 to go');
  });

  it('every box ticked: all done, good to go', async () => {
    setup(plan({
      targets: { ...c, bidsSelf: 100 }, done: { ...c, bidsSelf: 100 }, bidsBidderAuto: 0,
      todayInterviews: [iv()], interviewsMarked: { marked: 1, total: 1 },
      items: [item({ id: 'r1', text: 'A', result: { done: true, value: null, target: null } })],
    }));
    await daily();
    expect(head(/^Today/)).toBe('Today · Wed, Nov 183 of 3 done');
    expect(screen.getAllByRole('status').map((s) => s.textContent)).toContain(`✓ ${DONE}`);
  });

  const nothing = { targets: { ...c }, items: [], todayInterviews: [], interviewsMarked: { marked: 0, total: 0 } };

  it('no plan for the week: never "good to go" and no count, only that the admin sets the goal', async () => {
    setup(plan({ ...nothing, weekSaved: false }));
    expect(await screen.findByText('No goal for this week yet. Your admin sets it.')).toBeTruthy();
    expect(head(/^Today/)).toBe('Today · Wed, Nov 18');
    expect(screen.queryByText(/All done/)).toBeNull();
  });

  it("no plan for the week, on someone else's Home: an admin gets the link that sets goals, a teammate and a past week do not", async () => {
    vi.mocked(api.getDayPlan).mockResolvedValue(plan({ ...nothing, weekSaved: false }) as never);
    const open = (props: { readOnly?: boolean; day?: string }) => render(
      <SWRConfig value={{ provider: () => new Map() }}><MemoryRouter><MyHome userId="u2" {...props} /></MemoryRouter></SWRConfig>,
    );
    open({});
    expect((await screen.findByRole('link', { name: 'Set weekly goals' })).getAttribute('href')).toBe('/plans?view=setup');
    cleanup();
    open({ readOnly: true });
    expect(await screen.findByText('No goal for this week yet.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Set weekly goals' })).toBeNull();
    cleanup();
    vi.mocked(api.getDayPlan).mockResolvedValue(plan({ ...nothing, weekSaved: false, date: '2026-11-11' }) as never);
    open({ day: '2026-11-11' });
    expect(await screen.findByText('No goal was set for this week.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Set weekly goals' })).toBeNull();
  });

  it("the week's goals are the last row of Today, after its list, with no box and not counted", async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue({ weekStart: '2026-11-16', recapNotes: 'US roles first', days: [] } as never);
    setup(plan());
    const note = await screen.findByText('US roles first');
    const daily = screen.getByRole('list', { name: 'Daily' });
    expect(daily.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(daily.contains(note)).toBe(false);
    const goals = screen.getByRole('list', { name: 'Goals this week' }).parentElement?.parentElement as HTMLElement;
    expect(within(goals).queryByRole('checkbox')).toBeNull();
    cleanup();
    setup(plan({ items: [] }));
    await screen.findByText('US roles first');
    expect(head(/^Today/)).toBe('Today · Wed, Nov 180 of 1 done · 1 to go'); // the bids
  });

  it('a planned week with nothing on this day says so instead of "all done"', async () => {
    setup(plan(nothing));
    expect(await screen.findByText('No bid target or interviews for this day.')).toBeTruthy();
    expect(screen.queryByText(/All done/)).toBeNull();
  });

  it('all ticked with older items waiting: done, but not "good to go"', async () => {
    vi.mocked(api.getDashboardPending).mockResolvedValue({
      interviews: [], profiles: [{ accountId: 'a2', name: 'Theo', kind: 'no_bids', idleDays: 21, capped: false, bids: null, tailorScore: null }], bidders: [], counts: {},
    } as never);
    setup(plan({ ...nothing, items: [item({ id: 'r1', text: 'A', result: { done: true, value: null, target: null } })] }));
    expect(await screen.findByText(/All done for today\. 1 older item still waiting\./)).toBeTruthy();
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it("saves on New York's day when the browser is already on the next one", async () => {
    vi.setSystemTime(new Date('2026-11-19T04:30:00Z')); // 11:30 PM on Nov 18 in New York
    setup(plan());
    await daily();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-11-18', undefined);
  });

  it('an old response without the interviews fields still shows the count it has, with no box', async () => {
    setup(plan());
    const row = await rowOf('Interviews');
    expect(row.textContent).toContain('Interviews today2 of 2');
    expect(row.textContent).not.toContain('marked');
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('list', { name: "Today's interviews" })).toBeNull();
  });
});

describe("MyHome: today's interviews", () => {
  const rounds = async () => within(await screen.findByRole('list', { name: "Today's interviews" })).getAllByRole('listitem');
  const show = (list: object[]) => setup(plan({ todayInterviews: list, interviewsMarked: { marked: 0, total: list.length } }));
  const unmarked = (o: object = {}) => iv({
    interviewId: 'iv-b', roundId: 'r-b', companyName: 'Globex', profileName: 'Data profile', stage: 'intro', status: 'scheduled', state: 'unmarked',
    scheduledAt: '2026-11-18T20:30:00Z', endsAt: '2026-11-18T20:55:00Z',
    who: { kind: 'caller', name: 'Muhammad', assigned: true, confirmed: true }, steps: [{ stage: 'intro', state: 'today' }], ...o,
  });

  it('lists the rounds in the order given with time, company, profile, who, the steps and the status', async () => {
    show([
      iv(),
      unmarked(),
      iv({
        interviewId: 'iv-c', roundId: 'r-c', companyName: 'Initech', stage: 'final', status: 'scheduled', state: 'upcoming',
        scheduledAt: '2026-11-19T03:00:00Z', endsAt: '2026-11-19T03:45:00Z', who: { kind: 'caller', name: null, assigned: false, confirmed: false },
        steps: [{ stage: 'intro', state: 'passed' }, { stage: 'tech1', state: 'passed' }, { stage: 'final', state: 'today' }],
      }),
    ]);
    const [a, b, d] = await rounds();
    expect(a.textContent).toContain('10:00 AM · Acme · Backend profile · Self');
    expect(a.textContent).toContain('Completed ✓');
    expect(a.textContent).toContain('Intro ✓ passed → Tech round 1 · today');
    expect(within(a).queryByRole('button')).toBeNull();
    expect(b.textContent).toContain('2:30 PM · Globex · Data profile · Caller: Muhammad ✓ confirmed');
    expect(b.textContent).toContain('Ended 2:55 PM · not marked');
    expect(within(b).getAllByRole('button').map((x) => x.textContent)).toEqual(['Completed', 'Passed', 'Rejected', 'Rescheduled', 'Canceled']);
    expect(d.textContent).toContain('9:00 PM · Initech · Backend profile · Caller: not assigned yet');
    expect(d.textContent).toContain('In 2 hours');
    expect(d.textContent).toContain('Intro ✓ passed → Tech round 1 ✓ passed → Final · today');
    expect(within(d).queryByRole('button')).toBeNull();
  });

  it.each([
    [{ kind: 'self', name: null, assigned: false, confirmed: false }, 'Self'],
    [{ kind: 'caller', name: 'Muhammad', assigned: true, confirmed: true }, 'Caller: Muhammad ✓ confirmed'],
    [{ kind: 'caller', name: 'Muhammad', assigned: true, confirmed: false }, 'Caller: Muhammad'],
    [{ kind: 'caller', name: null, assigned: false, confirmed: false }, 'Caller: not assigned yet'],
  ])('who takes it: %#', async (who, text) => {
    show([iv({ who })]);
    expect((await rounds())[0].textContent).toContain(`10:00 AM · Acme · Backend profile · ${text}Completed`);
  });

  it.each([
    [{ state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T01:25:00Z', endsAt: '2026-11-19T02:00:00Z' }, 'In 25 minutes'],
    [{ state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T01:01:00Z', endsAt: '2026-11-19T02:00:00Z' }, 'In 1 minute'],
    [{ state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T02:00:00Z', endsAt: '2026-11-19T02:30:00Z' }, 'In 1 hour'],
    [{ state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T04:00:00Z', endsAt: '2026-11-19T04:30:00Z' }, 'In 3 hours'],
    [{ state: 'now', status: 'scheduled', scheduledAt: '2026-11-19T00:30:00Z', endsAt: '2026-11-19T01:30:00Z' }, 'Happening now'],
    [{ state: 'unmarked', status: 'scheduled', scheduledAt: '2026-11-18T20:30:00Z', endsAt: '2026-11-18T20:55:00Z' }, 'Ended 2:55 PM · not marked'],
    [{ state: 'completed', status: 'completed' }, 'Completed ✓'],
    [{ state: 'passed', status: 'passed' }, 'Passed ✓'],
    [{ state: 'rejected', status: 'rejected' }, 'Rejected'],
    [{ state: 'canceled', status: 'canceled' }, 'Canceled'],
    [{ state: 'rescheduled', status: 'scheduled', rescheduledTo: '2026-11-20T16:00:00Z' }, 'Rescheduled to Nov 20'],
  ])('status of the round: %#', async (over, text) => {
    show([iv(over)]);
    const [row] = await rounds();
    expect(within(row).getByText(text)).toBeTruthy();
    expect(within(row).queryAllByRole('button').length).toBe(text.endsWith('not marked') ? 5 : 0);
  });

  it('the steps trail names how each earlier round ended', async () => {
    show([iv({ steps: [
      { stage: 'intro', state: 'passed' }, { stage: 'tech1', state: 'rejected' }, { stage: 'tech1', state: 'canceled' },
      { stage: 'tech1', state: 'held' }, { stage: 'final', state: 'today' },
    ] })]);
    expect((await rounds())[0].textContent).toContain('Intro ✓ passed → Tech round 1 ✗ rejected → Tech round 1 canceled → Tech round 1 → Final · today');
  });

  it('the time left and the state follow the clock without asking the server again', async () => {
    show([iv({ state: 'upcoming', status: 'scheduled', scheduledAt: '2026-11-19T01:01:30Z', endsAt: '2026-11-19T01:02:30Z' })]);
    const [row] = await rounds();
    expect(within(row).getByText('In 2 minutes')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(within(row).getByText('In 1 minute')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(within(row).getByText('Happening now')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(within(row).getByText('Ended 7:02 PM · not marked')).toBeTruthy();
    expect(within(row).getAllByRole('button')).toHaveLength(5);
    expect(api.getDayPlan).toHaveBeenCalledTimes(1);
  });

  it('Completed saves at once, then refetches the day, the week and the pending items', async () => {
    vi.mocked(api.updateInterviewStage).mockResolvedValue({} as never);
    show([unmarked()]);
    const [row] = await rounds();
    fireEvent.click(within(row).getByRole('button', { name: 'Completed' }));
    await waitFor(() => expect(api.updateInterviewStage).toHaveBeenCalledWith('iv-b', 'r-b', { status: 'completed' }));
    await waitFor(() => expect(api.getDayPlan).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.getDashboardWeek).toHaveBeenCalledTimes(2));
    expect(api.getDashboardPending).toHaveBeenCalledTimes(2);
  });

  it("a round's buttons are disabled while its save is in flight", async () => {
    vi.mocked(api.updateInterviewStage).mockReturnValue(new Promise(() => {}) as never);
    show([unmarked()]);
    const [row] = await rounds();
    fireEvent.click(within(row).getByRole('button', { name: 'Completed' }));
    await waitFor(() => expect(within(row).getAllByRole('button').every((b) => (b as HTMLButtonElement).disabled)).toBe(true));
  });

  it('Passed asks for optional feedback', async () => {
    vi.mocked(api.updateInterviewStage).mockResolvedValue({} as never);
    show([unmarked()]);
    fireEvent.click(within((await rounds())[0]).getByRole('button', { name: 'Passed' }));
    const dialog = await screen.findByRole('dialog', { name: /Passed to next round · Globex/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save as Passed' }));
    await waitFor(() => expect(api.updateInterviewStage).toHaveBeenCalledWith('iv-b', 'r-b', { status: 'passed', statusNote: '' }));
  });

  it.each([
    ['Rejected', /Reject round · Globex/, /Why was it rejected\?/, 'experience', 'rejected'],
    ['Canceled', /Cancel round · Globex/, /Why was it canceled\?/, 'company', 'canceled'],
  ])('%s asks the reason before saving', async (label, title, question, reason, status) => {
    vi.mocked(api.updateInterviewStage).mockResolvedValue({} as never);
    show([unmarked()]);
    fireEvent.click(within((await rounds())[0]).getByRole('button', { name: label }));
    const dialog = await screen.findByRole('dialog', { name: title });
    const save = within(dialog).getByRole('button', { name: `Save as ${label}` }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(question), { target: { value: reason } });
    fireEvent.click(save);
    await waitFor(() => expect(api.updateInterviewStage).toHaveBeenCalledWith('iv-b', 'r-b', { status, statusNote: '', statusReason: reason }));
  });

  it('Rescheduled opens the Change time dialog and sends the new time with the reason', async () => {
    vi.mocked(api.updateInterviewStage).mockResolvedValue({} as never);
    show([unmarked()]);
    fireEvent.click(within((await rounds())[0]).getByRole('button', { name: 'Rescheduled' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change time · Intro' });
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-11-25' } });
    fireEvent.change(within(dialog).getByLabelText(/Why was it rescheduled\?/), { target: { value: 'technical' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateInterviewStage).toHaveBeenCalledWith('iv-b', 'r-b', {
      scheduledAt: '2026-11-25T20:30:00.000Z', rescheduleReason: 'technical', rescheduleNote: '',
    }));
    await waitFor(() => expect(api.getDayPlan).toHaveBeenCalledTimes(2));
  });
});

describe('MyHome: Waiting on you and Follow up', () => {
  const round = (o: object = {}) => ({
    interviewId: 'iv1', roundId: 'r1', companyName: 'Acme', profileName: 'John D', ownerId: 'me', ownerName: 'Me',
    stage: 'intro', status: 'completed', scheduledAt: '2026-11-10T15:00:00Z', endsAt: '2026-11-10T16:00:00Z', need: 'follow_up', ...o,
  });
  const outcome = (n: number) => round({ interviewId: `o${n}`, roundId: `o${n}`, companyName: `Out ${n}`, status: 'scheduled', need: 'outcome' });
  const waiting = (interviews: object[], rest: object = {}) =>
    vi.mocked(api.getDashboardPending).mockResolvedValue({ interviews, profiles: [], bidders: [], counts: {}, ...rest } as never);
  /** Waiting on you, opened (it is folded at first). */
  const block = async () => {
    const box = await screen.findByRole('group', { name: /^Waiting on you/ });
    const fold = within(box).getAllByRole('button')[0];
    if (fold.getAttribute('aria-expanded') === 'false') fireEvent.click(fold);
    return box;
  };
  const tickOf = (company: string) => screen.findByRole('checkbox', { name: `I followed up with ${company}` }) as Promise<HTMLInputElement>;

  it('Waiting on you is hidden when nothing waits, and there is no Follow up row', async () => {
    setup(plan());
    await screen.findByLabelText('Bidder Management');
    await waitFor(() => expect(api.getDashboardPending).toHaveBeenCalledWith(undefined));
    await act(async () => {});
    expect(screen.queryByText(/Waiting on you|Follow up/)).toBeNull();
  });

  it('Waiting on you is its own block under Today, folded with its counts; the follow-ups are rows of Today with a box', async () => {
    waiting([round(), round({ interviewId: 'iv2', roundId: 'r2', companyName: 'Initech', stage: 'final' }), outcome(1)], {
      profiles: [{ accountId: 'a2', name: 'Theo Deng', kind: 'no_bids', idleDays: 21, capped: false, bids: null, tailorScore: null }],
      bidders: [{ bidderId: 'b1', name: 'Ali', kind: 'not_bidding', days: 2, recent: null, before: null }],
    });
    setup(plan());
    const box = await screen.findByRole('group', { name: /^Waiting on you/ });
    const today = screen.getByRole('heading', { name: /^Today/ });
    expect(today.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // Today first
    expect(box.contains(today) || today.closest('section')?.contains(box)).toBe(false);
    const fold = within(box).getByRole('button', { name: 'Waiting on you 1 not marked' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(within(box).getByText('1 interview · 1 profile · 1 bidder')).toBeTruthy();
    fireEvent.click(fold);
    expect(within(box).getAllByRole('list').map((l) => l.getAttribute('aria-label'))).toEqual(['Interviews', 'Profiles', 'Bidders']);
    expect(box.textContent).not.toContain('Acme');

    const daily = screen.getByRole('list', { name: 'Daily' });
    const rows = within(daily).getAllByText('Follow up').map((x) => x.closest('li') as HTMLElement);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Follow upAcme · Intro · no result for 8 daystick when you have followed up', 'Follow upInitech · Final · no result for 8 days',
    ]);
    const tick = within(rows[0]).getByRole('checkbox', { name: 'I followed up with Acme' }) as HTMLInputElement;
    expect(tick.checked).toBe(false);
    expect(within(rows[0]).queryByRole('button')).toBeNull();
    // Bids (under target) and the two follow-ups and the two routines are open; the old response has no Interviews box
    expect(head(/^Today/)).toBe('Today · Wed, Nov 180 of 5 done · 5 to go');
  });

  it("Waiting on you does not repeat today's unmarked rounds: they are answered in Today", async () => {
    waiting([round(), outcome(1), outcome(2)]);
    setup(plan({
      todayInterviews: [iv({ interviewId: 'o1', roundId: 'o1', state: 'unmarked', status: 'scheduled' })],
      interviewsMarked: { marked: 0, total: 1 },
    }));
    const box = await block();
    expect(box.textContent).toContain('Out 2');
    expect(box.textContent).not.toContain('Out 1');
  });

  it('ticking a follow-up records it, stays ticked and disabled meanwhile, then the row leaves and the page is read again', async () => {
    waiting([round()]);
    let done: (v: unknown) => void = () => {};
    vi.mocked(api.followUpInterviewStage).mockReturnValue(new Promise((resolve) => { done = resolve; }) as never);
    setup(plan());
    const tick = await tickOf('Acme');
    fireEvent.click(tick);
    expect(api.followUpInterviewStage).toHaveBeenCalledWith('iv1', 'r1');
    await waitFor(() => expect(tick.disabled).toBe(true));
    expect(tick.checked).toBe(true);
    fireEvent.click(tick);
    expect(api.followUpInterviewStage).toHaveBeenCalledTimes(1);
    waiting([]);
    await act(async () => { done({}); });
    await waitFor(() => expect(screen.queryByText('Follow up')).toBeNull());
    expect(api.getDashboardPending).toHaveBeenCalledTimes(2);
    expect(api.getDayPlan).toHaveBeenCalledTimes(2);
    expect(api.getDashboardWeek).toHaveBeenCalledTimes(2);
  });

  it('pressing the "Follow up" name ticks the follow-up too, not only the small box', async () => {
    waiting([round()]);
    vi.mocked(api.followUpInterviewStage).mockReturnValue(new Promise(() => {}) as never);
    setup(plan());
    await tickOf('Acme');
    fireEvent.click(screen.getByText('Follow up'));
    expect(api.followUpInterviewStage).toHaveBeenCalledWith('iv1', 'r1');
  });

  it('a failed follow-up keeps the row, unticked and usable again', async () => {
    waiting([round()]);
    vi.mocked(api.followUpInterviewStage).mockRejectedValue(new Error('nope'));
    setup(plan());
    const tick = await tickOf('Acme');
    fireEvent.click(tick);
    await waitFor(() => expect(api.followUpInterviewStage).toHaveBeenCalled());
    await waitFor(() => expect(tick.disabled).toBe(false));
    expect(tick.checked).toBe(false);
  });

  it('a pending row is answered from the block: Rejected asks the reason before saving', async () => {
    waiting([round({ need: 'heard_back', followedUpAt: '2026-11-11T12:00:00Z' })]);
    vi.mocked(api.updateInterviewStage).mockResolvedValue({} as never);
    setup(plan());
    const box = await block();
    fireEvent.click(within(box).getByRole('button', { name: 'Rejected' }));
    const dialog = await screen.findByRole('dialog', { name: /Reject round · Acme/ });
    const save = within(dialog).getByRole('button', { name: 'Save as Rejected' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Why was it rejected\?/), { target: { value: 'experience' } });
    fireEvent.click(save);
    await waitFor(() => expect(api.updateInterviewStage).toHaveBeenCalledWith(
      'iv1', 'r1', { status: 'rejected', statusNote: '', statusReason: 'experience' },
    ));
  });

  it("an old server without the pending read: the follow-ups come from the needs-input list, an admin's by their own id", async () => {
    auth.role = 'admin';
    vi.mocked(api.getDashboardPending).mockRejectedValue(new Error('404'));
    vi.mocked(api.getNeedsInput).mockResolvedValue({
      items: [round(), round({ interviewId: 'iv8', roundId: 'r8', companyName: 'Theirs', ownerId: 'other' })], counts: {},
    } as never);
    setup(plan());
    expect(await tickOf('Acme')).toBeTruthy();
    expect(screen.queryByText('Theirs')).toBeNull();
    expect(screen.queryByText(/Pending items/)).toBeNull();
    expect(vi.mocked(api.getNeedsInput).mock.calls.every(([u]) => u === 'me')).toBe(true);
  });
});
