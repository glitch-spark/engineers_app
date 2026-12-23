// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, useLocation } from 'react-router-dom';
import type { ComponentProps } from 'react';
import { SWRConfig } from 'swr';
import * as api from '../api/endpoints';
import { LeaveGuardProvider } from '../components/LeaveGuard';
import Report from './Report';

const auth = vi.hoisted(() => ({ role: 'staff' }));
const grid = vi.hoisted(() => ({ real: false }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u', role: auth.role } }) }));
vi.mock('../lib/useFirstTeamMember', () => ({ useTeamLookup: () => ({ data: undefined }) }));
vi.mock('../components/report/GoalGrid', async (orig) => {
  const { useState } = await import('react');
  const Real = (await orig<typeof import('../components/report/GoalGrid')>()).default;
  return {
    default: (props: ComponentProps<typeof Real>) => (grid.real ? <Real {...props} /> : <Grid {...props} />),
  };
  function Grid({ week, onDirtyChange, onCancel }: { week: string; onDirtyChange?: (d: boolean) => void; onCancel: () => void }) {
    const [edited, setEdited] = useState(false);
    return (
      <div>
        <span>grid {week}{edited ? ' edited' : ''}</span>
        <button type="button" onClick={() => { setEdited(true); onDirtyChange?.(true); }}>edit</button>
        <button type="button" onClick={onCancel}>Cancel goals</button>
      </div>
    );
  }
});
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, error: toast.error } };
});
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()),
  getWeekPlan: vi.fn(() => new Promise(() => {})),
  getTeamReport: vi.fn(() => new Promise(() => {})),
  getDayPlan: vi.fn(() => new Promise(() => {})),
  putDayPlan: vi.fn(),
  putWeekNote: vi.fn(),
  putWeekStandup: vi.fn(),
  getTeamWeek: vi.fn(),
  putTeamWeek: vi.fn(),
}));
const never = () => new Promise<never>(() => {});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T00:10:00Z')); // Wednesday, 6:10 PM in Chicago
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const read of [api.getWeekPlan, api.getTeamReport, api.getDayPlan]) vi.mocked(read).mockReset().mockImplementation(never);
  vi.mocked(api.putDayPlan).mockReset();
  auth.role = 'staff';
  grid.real = false;
});

// As in LeaveGuard.test: a data router makes a Request per move, and Node's takes no jsdom AbortSignal.
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, { signal: _signal, ...init }: RequestInit = {}) { super(input, init); }
} as typeof Request;

/** The page as the app mounts it: a data router, and the guard that asks before unsaved work is lost. */
const app = (router: ReturnType<typeof createMemoryRouter>) => <RouterProvider router={router} />;
const routerAt = (...urls: string[]) => createMemoryRouter([
  { path: '/plans', element: <LeaveGuardProvider><Report /><Url /><Link to="/plans">Plans</Link><Link to="/home">Home</Link></LeaveGuardProvider> },
  { path: '/home', element: <p>home page</p> },
], { initialEntries: urls });
/** Opens the last url; the others are behind it. */
const open = (...urls: string[]) => {
  const router = routerAt(...urls);
  render(<SWRConfig value={{ provider: () => new Map() }}>{app(router)}</SWRConfig>);
  return router;
};
function Url() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}
const query = () => Object.fromEntries(new URLSearchParams(screen.getByTestId('url').textContent ?? ''));
const link = (name: string) => screen.getByRole('link', { name });
const isCurrent = (name: string) => link(name).getAttribute('aria-current') === 'page';
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

const question = () => screen.queryByRole('dialog', { name: 'Leave without saving?' });
const answer = async (choice: 'Cancel' | 'Discard changes') => {
  const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole('button', { name: choice }));
  await waitFor(() => expect(question()).toBeNull());
};

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const weekOf = (weekStart: string, over: object = {}) => ({
  weekStart, exists: true, draft: false, userId: 'u', goal: { ...counts, bidsSelf: 1200 }, done: counts, routines: [], weeklyGoals: [],
  progress: {}, recapNotes: '', stages: { self: {}, caller: {} }, days: [], plansOwnWeek: true, dayBids: {},
  satGoal: { bidsSelf: 200, bidsBidder: null }, ...over,
});
const dayOf = (date: string, over: object = {}) => ({
  date, exists: true, userId: 'u', targets: counts, items: [], progress: {}, focus: [], done: counts, bidsBidderAuto: 0,
  interviews: { self: 0, caller: 0, stages: { self: {}, caller: {} } }, notes: '', blockers: '', next: '', submittedAt: null,
  late: false, loggedAt: null, submitted: false, weekSaved: true, ...over,
});
/** Every read answers, for the week or day it is asked for. */
const serve = (week: object = {}) => {
  vi.mocked(api.getWeekPlan).mockImplementation(async (w) => weekOf(w, week) as never);
  vi.mocked(api.getDayPlan).mockImplementation(async (d) => dayOf(d) as never);
  vi.mocked(api.getTeamReport).mockImplementation(async (weekStart) => ({ weekStart, users: [
    { userId: 'ana', name: 'Ana', email: null, goal: counts, satGoal: null, recapNotes: '', bidsWeekday: 0, bidsSaturday: 0,
      planSoFar: 0, today: null, standupsPosted: 0, done: counts, itemsDone: 0, itemsTotal: 0, lastLoggedDate: null, hasWeeklyPlan: true },
  ] }));
};
const rail = async () => within(await screen.findByRole('group', { name: 'Day' })).getAllByRole('button');
/** The picked day's label, e.g. "Wed, Dec 23, today". */
/** A rail button's heading row, "WedDec 23Today", read as "Wed, Dec 23, today". */
const dayName = (row?: Element | null) => row?.textContent?.replace(/^(\w{3})(\w{3} \d+)(Today)?$/, (_, d, m, t) => `${d}, ${m}${t ? ', today' : ''}`);
const picked = async () => dayName((await rail()).find((b) => b.getAttribute('aria-pressed') === 'true')?.firstElementChild);
const day = async (label: string) => (await rail()).find((b) => b.textContent?.startsWith(label))!;
const entry = (date: string, over: object = {}) => ({ date, logged: true, submitted: false, late: false, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0, ...over });
const typeStandup = async () => fireEvent.change(await screen.findByLabelText(/^What did you do today/), { target: { value: 'my text' } });
const standup = () => (screen.getByLabelText(/^What did you do today/) as HTMLTextAreaElement).value;

describe('Report ?day=', () => {
  it('opens that day, in its own week', async () => {
    serve();
    open('/plans?day=2026-12-15');
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 15 standup' })).toBeTruthy();
    expect(await picked()).toBe('Tue, Dec 15');
    expect(screen.getByText('Week Dec 14 – Dec 19')).toBeTruthy();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-12-15', undefined);
  });
  it('old ?tab=daily links still land on their day; tab is otherwise ignored', async () => {
    serve();
    open('/plans?tab=daily&day=2026-12-15');
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 15 standup' })).toBeTruthy();
    cleanup();
    open('/plans?tab=daily');
    expect(await screen.findByRole('heading', { name: 'Wed, Dec 23 standup' })).toBeTruthy();
  });
  it('ignores a malformed day: today', async () => {
    serve();
    open('/plans?day=nope');
    expect(await picked()).toBe('Wed, Dec 23, today');
  });
  it('an admin with a day sees the team week', async () => {
    auth.role = 'admin';
    serve();
    open('/plans?day=2026-12-22');
    expect(await screen.findByRole('heading', { name: 'Team week' })).toBeTruthy();
    expect(api.getDayPlan).not.toHaveBeenCalled();
    expect(api.getWeekPlan).not.toHaveBeenCalled();
  });
  it("with ?user= shows that person's standup, read-only", async () => {
    auth.role = 'admin';
    serve();
    open('/plans?day=2026-12-22&user=ana');
    expect(await screen.findByText('No standup was posted.')).toBeTruthy();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-12-22', 'ana');
    expect(api.getWeekPlan).toHaveBeenCalledWith('2026-12-21', 'ana', '2026-12-23');
    expect(screen.queryByRole('form')).toBeNull();
    expect(link('← Team')).toBeTruthy();
  });
});

describe('Report one page', () => {
  it('has no tabs; a person sees the goals, the days and the standup together, in that order', async () => {
    serve();
    open('/plans');
    const goals = await screen.findByRole('heading', { name: 'Weekly goals' });
    const days = await screen.findByRole('group', { name: 'Day' });
    const standup = await screen.findByRole('heading', { name: 'Wed, Dec 23 standup' });
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(goals, days) && before(days, standup)).toBe(true);
    expect(screen.queryByRole('navigation', { name: 'Plan period' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Week plan and progress' })).toBeNull();
  });

  it('a day picked on the rail goes in ?day=, keeping the week and the person, and drops an old tab', async () => {
    serve();
    open('/plans?week=2026-12-14&user=ana');
    await click(await day('Thu'));
    expect(query()).toEqual({ week: '2026-12-14', user: 'ana', day: '2026-12-17' });
    expect(await screen.findByRole('heading', { name: 'Thu, Dec 17 standup' })).toBeTruthy();
    cleanup();
    open('/plans?tab=daily&week=2026-12-14');
    await click(await day('Fri'));
    expect(query()).toEqual({ week: '2026-12-14', day: '2026-12-18' });
  });

  it('staff switch between Mine and Team; the team table has no Standups column; admins get no switch', async () => {
    serve();
    open('/plans');
    expect(isCurrent('Mine')).toBe(true);
    await click(link('Team'));
    expect(query()).toEqual({ week: '2026-12-21', view: 'team' });
    expect(isCurrent('Team')).toBe(true);
    await screen.findByRole('button', { name: 'Ana' });
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Standups');
    await click(link('Mine'));
    expect(query()).toEqual({ week: '2026-12-21' });
    cleanup();
    auth.role = 'admin';
    open('/plans');
    expect(screen.queryByRole('link', { name: 'Mine' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
  });

  it('each day shows bids against its pace, its interviews and a missed standup; a Sunday only with an entry', async () => {
    serve({ days: [
      entry('2026-12-21', { pace: 200, done: { ...counts, bidsSelf: 150, interviewsSelf: 1, interviewsCaller: 1 } }),
      entry('2026-12-22', { submitted: true, pace: 210, done: { ...counts, bidsSelf: 220 } }),
      entry('2026-12-24', { pace: 230 }),
    ] });
    open('/plans');
    await waitFor(async () => expect((await rail()).map((b) => b.textContent)).toEqual([
      'MonDec 21150 / 20050 short2 interviews', 'TueDec 22220 / 210Done ✓', 'WedDec 23Today0', 'ThuDec 24— / 230Target 230', 'FriDec 250', 'SatDec 260',
    ]));
    expect(within(await day('Mon')).getByRole('img', { name: 'Standup not posted' })).toBeTruthy();
    expect(within(await day('Tue')).queryByRole('img')).toBeNull();
    cleanup();
    serve({ days: [entry('2026-12-20')] });
    open('/plans?week=2026-12-14');
    await waitFor(async () => expect(dayName((await rail()).at(-1)?.firstElementChild)).toBe('Sun, Dec 20'));
    cleanup();
    serve();
    open('/plans?day=2026-12-20');
    await waitFor(async () => expect(await rail()).toHaveLength(7));
    expect(await picked()).toBe('Sun, Dec 20');
  });

  it('says so with Retry when the week cannot be read, and still shows the standup', async () => {
    serve();
    vi.mocked(api.getWeekPlan).mockRejectedValueOnce(new Error('boom'));
    open('/plans');
    expect(await screen.findByText("Couldn't load this week")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Wed, Dec 23 standup' })).toBeTruthy();
    await click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('group', { name: 'Day' })).toBeTruthy();
  });

  it("changing week selects today in this week, else that week's Monday, also from a ?day= link", async () => {
    serve();
    open('/plans?day=2026-12-22');
    await click(screen.getByRole('button', { name: 'Previous week' }));
    await waitFor(async () => expect(await picked()).toBe('Mon, Dec 14'));
    await click(screen.getByRole('button', { name: 'Next week' }));
    await waitFor(async () => expect(await picked()).toBe('Wed, Dec 23, today'));
    await click(screen.getByRole('button', { name: 'Next week' }));
    await waitFor(async () => expect(await picked()).toBe('Mon, Dec 28'));
    await click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(async () => expect(await picked()).toBe('Wed, Dec 23, today'));
  });

  it("goes by Chicago's date, not the computer's", async () => {
    vi.setSystemTime(new Date('2026-12-21T04:00:00Z')); // Sunday 10 PM in Chicago, Monday in most of the world
    serve();
    open('/plans');
    expect(await picked()).toBe('Sun, Dec 20, today');
    expect(screen.getByText('Week Dec 14 – Dec 19')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'This week' })).toBeNull();
  });

  it('stays on its day and week when midnight passes; "This week" then goes to the new one', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T05:59:30Z')); // Sunday, just before midnight in Chicago
    serve({ days: [] });
    open('/plans');
    expect(await picked()).toBe('Sun, Dec 27, today');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(await picked()).toBe('Sun, Dec 27');
    await screen.findByText('No standup is needed on a Sunday.');
    await click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(async () => expect(await picked()).toBe('Mon, Dec 28, today'));
  });

  it('a failed refresh says so, with Retry, above the week it keeps', async () => {
    serve();
    const read = vi.mocked(api.getWeekPlan).getMockImplementation()!;
    open('/plans');
    await screen.findByRole('heading', { name: 'Weekly goals' });
    vi.mocked(api.getWeekPlan).mockRejectedValueOnce(new Error('boom')).mockImplementation(read);
    vi.mocked(api.putDayPlan).mockImplementation(async (d, body) => dayOf(d, { ...body, submitted: true }) as never);
    await typeStandup();
    await click(screen.getByRole('button', { name: 'Post standup' }));
    const alert = await screen.findByText("Couldn't refresh this week.");
    expect(alert.compareDocumentPosition(screen.getByRole('heading', { name: 'Weekly goals' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText("Couldn't refresh this week.")).toBeNull());
  });
});

describe('Report unsaved text', () => {
  it('a day, a week step and Mine / Team ask once; Cancel keeps the text', async () => {
    serve();
    open('/plans');
    await typeStandup();
    const before = query();
    for (const el of [await day('Tue'), screen.getByRole('button', { name: 'Previous week' }), link('Team')]) {
      fireEvent.click(el);
      await answer('Cancel');
      expect(standup()).toContain('my text');
      expect(query()).toEqual(before);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    await answer('Discard changes');
    await waitFor(async () => expect(await picked()).toBe('Mon, Dec 14'));
    fireEvent.click(await day('Tue')); // nothing typed here
    expect(question()).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 15 standup' })).toBeTruthy();
  });

  it('the view and day already shown ask nothing and keep the text', async () => {
    serve();
    open('/plans');
    await typeStandup();
    for (const el of [link('Mine'), await day('Wed')]) await click(el);
    expect(question()).toBeNull();
    expect(standup()).toContain('my text');
  });

  it('a link opened in a new tab asks nothing', async () => {
    serve();
    open('/plans');
    await typeStandup();
    document.addEventListener('click', (e) => e.preventDefault(), { once: true }); // jsdom can't open a tab
    fireEvent.click(link('Team'), { metaKey: true });
    expect(question()).toBeNull();
    expect(standup()).toContain('my text');
  });

  it('leaving for another page asks once, and staying keeps the text', async () => {
    serve();
    const router = open('/home', '/plans');
    await typeStandup();
    for (const leave of [() => fireEvent.click(link('Home')), () => void router.navigate(-1)]) {
      await act(async () => leave());
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      await click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(question()).toBeNull());
      expect(standup()).toContain('my text');
    }
    fireEvent.click(await day('Tue'));
    await answer('Discard changes');
    await waitFor(() => expect(router.state.location.search).toBe('?week=2026-12-21&day=2026-12-22'));
    expect(question()).toBeNull();
  });

  it('Back, Forward and the "Plans" link ask once; Cancel keeps text and URL, Discard goes', async () => {
    serve();
    const router = open('/plans?day=2026-12-21');
    await click(await day('Tue'));
    await click(await day('Wed'));
    await act(async () => { void router.navigate(-1); });
    expect(await picked()).toMatch(/^Tue/); // nothing typed: nothing asked
    expect(question()).toBeNull();
    await typeStandup();
    const before = query();
    const moves = [() => void router.navigate(-1), () => void router.navigate(1), () => fireEvent.click(link('Plans'))];
    for (const leave of moves) {
      await act(async () => leave());
      await answer('Cancel');
      expect(standup()).toContain('my text');
      expect(query()).toEqual(before);
    }
    await act(async () => { void router.navigate(-1); });
    await answer('Discard changes');
    await waitFor(async () => expect(await picked()).toMatch(/^Mon/));
    await typeStandup();
    await act(async () => { void router.navigate(1); });
    await answer('Discard changes');
    await waitFor(async () => expect(await picked()).toMatch(/^Tue/));
    await typeStandup();
    fireEvent.click(link('Plans'));
    await answer('Discard changes');
    await waitFor(async () => expect(await picked()).toBe('Wed, Dec 23, today'));
    expect(question()).toBeNull();
  });

  it('the "Plans" link to the URL already shown keeps typed text, also after midnight has passed', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-27T05:59:30Z')); // Saturday, just before midnight in Chicago
    serve();
    open('/plans');
    await typeStandup();
    act(() => { vi.advanceTimersByTime(60_000); });
    await click(link('Plans'));
    expect(question()).toBeNull();
    expect(standup()).toContain('my text');
    expect(await picked()).toBe('Sat, Dec 26');
  });

  it('Discard clears the form also when the new URL shows the same day or goals', async () => {
    serve();
    const daily = open('/plans');
    await typeStandup();
    await act(async () => { void daily.navigate('/plans?day=2026-12-23'); });
    await answer('Discard changes');
    await screen.findByLabelText(/^What did you do today/);
    expect(standup()).not.toContain('my text');
    cleanup();

    auth.role = 'admin';
    const goals = open('/plans?view=setup');
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    await act(async () => { void goals.navigate('/plans?view=setup&week=2026-12-21'); });
    await answer('Discard changes');
    expect(screen.getByText('grid 2026-12-21')).toBeTruthy();
  });

  it('a standup post that lands behind the question closes it', async () => {
    serve();
    open('/plans');
    await typeStandup();
    let land = () => {};
    vi.mocked(api.putDayPlan).mockImplementation((d, body) => new Promise((ok) => {
      land = () => ok(dayOf(d, { ...body, submitted: true }) as never);
    }));
    await click(screen.getByRole('button', { name: 'Post standup' }));
    fireEvent.click(await day('Tue'));
    await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await act(async () => land());
    await waitFor(() => expect(question()).toBeNull());
    expect(screen.getByRole('button', { name: 'Edit standup' })).toBeTruthy();
    await click(await day('Tue'));
    expect(question()).toBeNull();
    expect(query().day).toBe('2026-12-22');
  });

  it('after a post the page asks nothing and the rail reads the week again', async () => {
    serve();
    open('/plans');
    await typeStandup();
    vi.mocked(api.putDayPlan).mockImplementation(async (d, body) => dayOf(d, { ...body, submitted: true }) as never);
    const reads = vi.mocked(api.getWeekPlan).mock.calls.length;
    await click(screen.getByRole('button', { name: 'Post standup' }));
    await waitFor(() => expect(vi.mocked(api.getWeekPlan).mock.calls.length).toBeGreaterThan(reads));
    await click(await day('Tue'));
    expect(question()).toBeNull();
  });
});

describe('Report view=setup', () => {
  it('an admin opens the grid from the team table and Cancel goes back; view=setup renders the grid; staff with view=setup get their own page', async () => {
    auth.role = 'admin';
    open('/plans?week=2026-11-23');
    fireEvent.click(screen.getByRole('button', { name: 'Set weekly goals' }));
    expect(screen.getByText('grid 2026-11-23')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel goals' }));
    expect(document.activeElement).toBe(await screen.findByRole('button', { name: 'Set weekly goals' }));
    cleanup();

    open('/plans?week=2026-11-23&view=setup');
    expect(screen.getByText('grid 2026-11-23')).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Team' }).getAttribute('href')).toBe('/plans?week=2026-11-23');
    expect(screen.queryByRole('button', { name: 'Set weekly goals' })).toBeNull();
    cleanup();

    auth.role = 'staff';
    open('/plans?week=2026-11-23&view=setup');
    expect(screen.queryByText(/^grid/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set weekly goals' })).toBeNull();
    expect(isCurrent('Mine')).toBe(true);
  });
});

describe('Report saving the goals', () => {
  it('goes back to the team table with the new goals, asking nothing, focus on "Set weekly goals"', async () => {
    auth.role = 'admin';
    grid.real = true;
    serve();
    let interviews = 4;
    const report = vi.mocked(api.getTeamReport).getMockImplementation()!;
    vi.mocked(api.getTeamReport).mockImplementation(async (w) => {
      const { weekStart, users } = await report(w);
      return { weekStart, users: users.map((u) => ({ ...u, goal: { ...counts, interviewsSelf: interviews } })) };
    });
    vi.mocked(api.getTeamWeek).mockImplementation(async (weekStart) => ({ weekStart, users: [
      { userId: 'ana', name: 'Ana', exists: true, goal: { bidsSelf: 0, bidsBidder: 0, interviewsSelf: interviews }, satGoal: null },
    ] }));
    vi.mocked(api.putTeamWeek).mockImplementation(async (_w, rows) => {
      interviews = rows[0].goal.interviewsSelf;
      return { results: rows.map((r) => ({ userId: r.userId, ok: true, error: null })) };
    });
    open('/plans');
    const row = async () => (await screen.findByRole('button', { name: 'Ana' })).closest('tr')!.textContent;
    expect(await row()).toContain('0 / 4');
    await click(screen.getByRole('button', { name: 'Set weekly goals' }));
    fireEvent.change(await screen.findByLabelText('Ana Interviews'), { target: { value: '9' } });
    let land = () => {};
    const read = vi.mocked(api.getTeamReport).getMockImplementation()!;
    vi.mocked(api.getTeamReport).mockImplementationOnce((w) => new Promise((ok) => { land = () => ok(read(w)); }));
    await click(screen.getByRole('button', { name: 'Save goals' }));
    expect(query()).toEqual({ week: '2026-12-21' });
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Set weekly goals' }));
    expect(screen.queryByText('/ 4', { exact: false })).toBeNull(); // the old goals do not flash back
    await act(async () => land());
    expect(await row()).toContain('0 / 9');
  });
});

describe('Report setup grid with unsaved edits', () => {
  it('asks in an in-app dialog (not window.confirm) before stepping the week or going back to Team; Cancel keeps the week and the edit', async () => {
    auth.role = 'admin';
    const native = vi.spyOn(window, 'confirm');
    open('/plans?week=2026-11-16&view=setup');
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(await screen.findByText('grid 2026-11-09')).toBeTruthy();
    expect(question()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    for (const name of ['Previous week', 'Next week', 'This week']) {
      fireEvent.click(screen.getByRole('button', { name }));
      await answer('Cancel');
      expect(screen.getByText('grid 2026-11-09 edited')).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Cancel goals' }));
    await answer('Cancel');
    expect(screen.getByText('grid 2026-11-09 edited')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '← Team' }));
    await answer('Cancel');
    expect(screen.getByText('grid 2026-11-09 edited')).toBeTruthy();
    expect(native).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await answer('Discard changes');
    expect(await screen.findByText('grid 2026-11-16')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    const cancel = screen.getByRole('button', { name: 'Cancel goals' });
    cancel.focus(); // as a real click does
    fireEvent.click(cancel);
    await answer('Discard changes');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Set weekly goals' })));
  });

});

describe('Report person page', () => {
  const plan = weekOf('2026-12-14', { routines: [{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }] });
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-15T18:00:00Z')); // Tuesday of the week under test, noon in Chicago
  });

  it('shows no to-dos', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    vi.mocked(api.getDayPlan).mockImplementation(async (d) => dayOf(d) as never);
    open('/plans?week=2026-12-14');
    await screen.findByRole('heading', { name: 'Weekly goals' });
    expect(screen.queryByText(/to-dos|Check inbox/i)).toBeNull();
  });

  it("keeps a teammate's page read-only, but a day still opens", async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    vi.mocked(api.getDayPlan).mockImplementation(async (d) => dayOf(d) as never);
    open('/plans?week=2026-12-14&user=other');
    await screen.findByRole('heading', { name: 'Weekly goals' });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(await day('Mon'));
    expect(await screen.findByRole('heading', { name: 'Mon, Dec 14 standup' })).toBeTruthy();
    expect(query()).toEqual({ week: '2026-12-14', user: 'other', day: '2026-12-14' });
  });
});

describe('Report week standup', () => {
  it('Mon to Fri it only says it opens Saturday', async () => {
    serve({ recapNotes: 'Ship it' });
    open('/plans');
    expect(await screen.findByText('Opens Saturday')).toBeTruthy();
  });
  it('on Saturday a post shows the posted view and refreshes the team report', async () => {
    vi.setSystemTime(new Date('2026-12-26T20:00:00Z')); // Saturday 2 PM in Chicago
    serve({ recapNotes: 'Ship it', standup: null });
    const posted = { goals: [{ text: 'Ship it', mark: 'done', why: '' }], extra: '', submittedAt: '2026-12-26T20:01:00Z', late: false };
    vi.mocked(api.putWeekStandup).mockImplementation(async (w) => weekOf(w, { recapNotes: 'Ship it', standup: posted }) as never);
    open('/plans');
    const group = await screen.findByRole('group', { name: 'Ship it' });
    fireEvent.click(within(group).getByLabelText('Done'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post week standup' })); });
    expect(api.putWeekStandup).toHaveBeenCalledWith('2026-12-21', { goals: [{ text: 'Ship it', mark: 'done' }], extra: '' });
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
  });
});

describe('Report week standup guard', () => {
  it('a marked goal is not lost to a week step without asking', async () => {
    vi.setSystemTime(new Date('2026-12-26T20:00:00Z')); // Saturday 2 PM in Chicago
    serve({ recapNotes: 'Ship it', standup: null });
    open('/plans');
    fireEvent.click(within(await screen.findByRole('group', { name: 'Ship it' })).getByLabelText('Done'));
    const before = query();
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    await answer('Cancel');
    expect(query()).toEqual(before);
    expect((within(screen.getByRole('group', { name: 'Ship it' })).getByLabelText('Done') as HTMLInputElement).checked).toBe(true);
  });
});

describe('Report week note', () => {
  it('is on Mine, saves on blur, and a note left unsaved asks before leaving', async () => {
    serve({ recapNotes: 'Old' });
    vi.mocked(api.putWeekNote).mockImplementation(async (w, recapNotes) => weekOf(w, { recapNotes }) as never);
    open('/plans');
    const note = (await screen.findByLabelText('My goals this week')) as HTMLTextAreaElement;
    expect(note.value).toBe('Old');
    fireEvent.change(note, { target: { value: 'Old, and more' } });
    await act(async () => { fireEvent.blur(note); });
    expect(api.putWeekNote).toHaveBeenCalledWith('2026-12-21', 'Old, and more');
    expect(await screen.findByText('Saved · your team sees these')).toBeTruthy();
  });
  it('a click right after typing is not held back: it goes, and the note is saved on the way', async () => {
    serve({ recapNotes: 'Old' });
    vi.mocked(api.putWeekNote).mockImplementation(async (w, recapNotes) => weekOf(w, { recapNotes }) as never);
    open('/plans?week=2026-12-21');
    const note = (await screen.findByLabelText('My goals this week')) as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: 'Typed just now' } });
    // As in a browser: pressing the day blurs the note (the save starts), then the click lands while it is in flight.
    await act(async () => { fireEvent.blur(note); });
    await click(await day('Tue'));
    expect(question()).toBeNull();
    expect(query().day).toBe('2026-12-22');
    await waitFor(() => expect(api.putWeekNote).toHaveBeenCalledWith('2026-12-21', 'Typed just now'));
  });
  it('a note that could not be saved asks before a move, as its text would be lost', async () => {
    serve({ recapNotes: 'Old' });
    vi.mocked(api.putWeekNote).mockRejectedValue(new Error('boom'));
    open('/plans?week=2026-12-21');
    const note = (await screen.findByLabelText('My goals this week')) as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: 'Lost?' } });
    await act(async () => { fireEvent.blur(note); });
    await screen.findByRole('alert');
    await click(await day('Tue'));
    await answer('Cancel');
    expect(query().day).toBeUndefined();
  });
  it('keeps asking after typing again on a failed save, as the unmount save may fail too', async () => {
    serve({ recapNotes: 'Old' });
    vi.mocked(api.putWeekNote).mockRejectedValue(new Error('boom'));
    open('/plans?week=2026-12-21');
    const note = (await screen.findByLabelText('My goals this week')) as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: 'Lost?' } });
    await act(async () => { fireEvent.blur(note); });
    await screen.findByRole('alert');
    fireEvent.change(note, { target: { value: 'Lost? Still' } });
    await click(await day('Tue'));
    await answer('Cancel');
    expect(query().day).toBeUndefined();
  });
  it('sits at the bottom of the week card, also with no goals', async () => {
    serve({ goal: counts, satGoal: null });
    open('/plans?week=2026-12-21');
    const card = (await screen.findByRole('region', { name: 'Weekly goals' }));
    expect(within(card).getByLabelText('My goals this week')).toBeTruthy();
    expect(within(card).getByText(/No goal for this week yet/)).toBeTruthy();
  });
  it("shows a teammate's note read-only", async () => {
    serve({ recapNotes: 'Out Friday' });
    open('/plans?user=ana');
    expect(await screen.findByRole('list', { name: 'Goals this week' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'My goals this week' })).toBeNull();
  });
  it("does not show the old week's note for the week being stepped to", async () => {
    serve({ recapNotes: 'Week one note' });
    open('/plans?week=2026-12-21');
    expect(((await screen.findByRole('textbox', { name: 'My goals this week' })) as HTMLTextAreaElement).value).toBe('Week one note');
    let arrive!: () => void;
    vi.mocked(api.getWeekPlan).mockImplementation((w) => new Promise((ok) => { arrive = () => ok(weekOf(w, { recapNotes: 'Week two note' }) as never); }));
    await click(screen.getByRole('button', { name: /next week/i }));
    await waitFor(() => expect(api.getWeekPlan).toHaveBeenCalledWith('2026-12-28', undefined, expect.anything()));
    expect(screen.queryByRole('textbox', { name: 'My goals this week' })).toBeNull();
    await act(async () => arrive());
    expect(((await screen.findByRole('textbox', { name: 'My goals this week' })) as HTMLTextAreaElement).value).toBe('Week two note');
  });
});
