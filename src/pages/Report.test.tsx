// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, useLocation } from 'react-router-dom';
import type { ComponentProps } from 'react';
import useSWR, { SWRConfig } from 'swr';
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
  putWeekPlan: vi.fn(),
  getDayPlan: vi.fn(() => new Promise(() => {})),
  putDayPlan: vi.fn(),
  getTeamWeek: vi.fn(),
  putTeamWeek: vi.fn(),
  getTeamDay: vi.fn(() => new Promise(() => {})),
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
  for (const read of [api.getWeekPlan, api.getTeamReport, api.getDayPlan, api.getTeamDay]) vi.mocked(read).mockReset().mockImplementation(never);
  vi.mocked(api.putWeekPlan).mockReset();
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
  vi.mocked(api.getTeamDay).mockImplementation(async (day) => ({ day, weekPosted: {}, people: [] }));
  vi.mocked(api.getTeamReport).mockImplementation(async (weekStart) => ({ weekStart, users: [
    { userId: 'ana', name: 'Ana', email: null, goal: counts, satGoal: null, recapNotes: '', bidsWeekday: 0, bidsSaturday: 0,
      standupsPosted: 0, done: counts, itemsDone: 0, itemsTotal: 0, lastLoggedDate: null, hasWeeklyPlan: true },
  ] }));
};
const strip = () => within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button');
const picked = () => strip().find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;
const day = (label: string) => strip().find((b) => b.textContent?.startsWith(label))!;
const typeStandup = async () => fireEvent.change(await screen.findByLabelText(/^What did you do today/), { target: { value: 'my text' } });
const standup = () => (screen.getByLabelText(/^What did you do today/) as HTMLTextAreaElement).value;

describe('Report ?day=', () => {
  it('opens Daily on that day, in its own week', async () => {
    serve();
    open('/plans?day=2026-12-15');
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 15 standup' })).toBeTruthy();
    expect(isCurrent('Daily')).toBe(true);
    expect(picked()).toMatch(/^Tue, Dec 15/);
    expect(screen.getByText('Week Dec 14 – Dec 19')).toBeTruthy();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-12-15', undefined);
  });
  it('ignores a malformed day: Weekly', () => {
    open('/plans?day=nope');
    expect(isCurrent('Weekly')).toBe(true);
    expect(screen.queryByRole('group', { name: 'Day' })).toBeNull();
  });
  it("an admin sees the team's standups that day", async () => {
    auth.role = 'admin';
    serve();
    open('/plans?day=2026-12-22');
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 22 standups' })).toBeTruthy();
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

describe('Report tabs', () => {
  it('Weekly and Daily keep the week, the person and the view', async () => {
    serve();
    open('/plans?week=2026-12-14&user=ana');
    await click(link('Daily'));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-14', user: 'ana' });
    await click(day('Thu'));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-14', user: 'ana', day: '2026-12-17' });
    await click(link('Weekly'));
    expect(query()).toEqual({ week: '2026-12-14', user: 'ana' });
    cleanup();

    open('/plans?day=2026-12-15&view=team');
    await click(link('Weekly'));
    expect(query()).toEqual({ week: '2026-12-14', view: 'team' });
    expect(await screen.findByRole('heading', { name: 'Team week' })).toBeTruthy();
    await click(link('Daily'));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-14', view: 'team' });
    expect(await screen.findByRole('heading', { name: 'Mon, Dec 14 standups' })).toBeTruthy();
  });

  it('staff see Mine and Team, on both tabs; admins do not', async () => {
    serve();
    open('/plans?tab=daily');
    expect(isCurrent('Mine')).toBe(true);
    await click(link('Team'));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-21', view: 'team' });
    expect(isCurrent('Team')).toBe(true);
    await click(link('Mine'));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-21' });
    cleanup();
    auth.role = 'admin';
    open('/plans');
    expect(screen.queryByRole('link', { name: 'Mine' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
  });

  it('a day in the week table opens Daily on it', async () => {
    serve();
    open('/plans');
    fireEvent.click(await screen.findByRole('button', { name: 'Tue, Dec 22' }));
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-21', day: '2026-12-22' });
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 22 standup' })).toBeTruthy();
  });
});

describe('Report days', () => {
  it("labels each day with the person's standup; a Sunday only with an entry", async () => {
    const entry = (date: string, over: object = {}) => ({ date, logged: true, submitted: false, late: false, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0, ...over });
    serve({ days: [entry('2026-12-21', { submitted: true })] });
    open('/plans?tab=daily');
    await waitFor(() => expect(strip().map((b) => b.textContent)).toEqual([
      'Mon, Dec 21Posted', 'Tue, Dec 22Missed', 'Wed, Dec 23, todayDue now', 'Thu, Dec 24Upcoming', 'Fri, Dec 25Upcoming', 'Sat, Dec 26Upcoming',
    ]));
    cleanup();
    serve({ days: [entry('2026-12-20')] });
    open('/plans?tab=daily&week=2026-12-14');
    await waitFor(() => expect(strip().at(-1)?.textContent).toBe('Sun, Dec 20'));
    cleanup();
    serve();
    open('/plans?day=2026-12-20');
    expect(strip()).toHaveLength(7);
    expect(picked()).toBe('Sun, Dec 20');
  });

  it('claims no status while the week is loading, and says so with Retry when it cannot be read', async () => {
    serve();
    vi.mocked(api.getWeekPlan).mockRejectedValueOnce(new Error('boom'));
    open('/plans?tab=daily');
    expect(strip()[0].textContent).toBe('Mon, Dec 21');
    expect(await screen.findByText("Couldn't load this week's standups.")).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Retry' }));
    expect(strip()[0].textContent).toBe('Mon, Dec 21Missed');
  });

  it("changing week selects today in this week, else that week's Monday, also from a ?day= link", async () => {
    serve();
    open('/plans?day=2026-12-22');
    await click(screen.getByRole('button', { name: 'Previous week' }));
    expect(picked()).toMatch(/^Mon, Dec 14/);
    expect(isCurrent('Daily')).toBe(true);
    await click(screen.getByRole('button', { name: 'Next week' }));
    expect(picked()).toMatch(/^Wed, Dec 23, today/);
    await click(screen.getByRole('button', { name: 'Next week' }));
    expect(picked()).toMatch(/^Mon, Dec 28/);
    await click(screen.getByRole('button', { name: 'This week' }));
    expect(picked()).toMatch(/^Wed, Dec 23, today/);
  });

  it("goes by Chicago's date, not the computer's", async () => {
    vi.setSystemTime(new Date('2026-12-21T04:00:00Z')); // Sunday 10 PM in Chicago, Monday in most of the world
    serve();
    open('/plans?tab=daily');
    expect(picked()).toBe('Sun, Dec 20, today');
    expect(screen.getByText('Week Dec 14 – Dec 19')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'This week' })).toBeNull();
  });

  it('stays on its day and week when midnight passes; "This week" then goes to the new one', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T05:59:30Z')); // Sunday, just before midnight in Chicago
    serve({ days: [] });
    open('/plans?tab=daily');
    expect(picked()).toBe('Sun, Dec 27, today');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(picked()).toBe('Sun, Dec 27');
    await screen.findByText('No standup is needed on a Sunday.');
    await click(screen.getByRole('button', { name: 'This week' }));
    expect(picked()).toBe('Mon, Dec 28, todayDue 6 PM');
  });
});

describe('Report unsaved text', () => {
  it('on Daily: tab, day, week and Mine / Team ask once; Cancel keeps the text', async () => {
    serve();
    open('/plans?tab=daily');
    await typeStandup();
    const before = query();
    for (const el of [link('Weekly'), day('Tue'), screen.getByRole('button', { name: 'Previous week' }), link('Team')]) {
      fireEvent.click(el);
      await answer('Cancel');
      expect(standup()).toContain('my text');
      expect(query()).toEqual(before);
    }
    fireEvent.click(day('Tue'));
    await answer('Discard changes');
    expect(await screen.findByRole('heading', { name: 'Tue, Dec 22 standup' })).toBeTruthy();
    await click(link('Weekly')); // nothing typed here
    expect(question()).toBeNull();
    expect(isCurrent('Weekly')).toBe(true);
  });

  it('the tab, view and day already shown ask nothing and keep the text', async () => {
    serve();
    open('/plans?tab=daily');
    await typeStandup();
    for (const el of [link('Daily'), link('Mine'), day('Wed')]) await click(el);
    expect(question()).toBeNull();
    expect(standup()).toContain('my text');
  });

  it('a link opened in a new tab asks nothing', async () => {
    serve();
    open('/plans?tab=daily');
    await typeStandup();
    document.addEventListener('click', (e) => e.preventDefault(), { once: true }); // jsdom can't open a tab
    fireEvent.click(link('Weekly'), { metaKey: true });
    expect(question()).toBeNull();
    expect(standup()).toContain('my text');
  });

  it('on Weekly: bids and notes ask before a tab, day, week or Mine / Team change', async () => {
    serve();
    open('/plans');
    const bids = async () => (await screen.findByLabelText('Bids planned for Thu, Dec 24')) as HTMLInputElement;
    fireEvent.change(await bids(), { target: { value: '77' } });
    for (const el of [link('Daily'), screen.getByRole('button', { name: 'Tue, Dec 22' }), screen.getByRole('button', { name: 'Next week' }), link('Team')]) {
      fireEvent.click(el);
      await answer('Cancel');
      expect((await bids()).value).toBe('77');
    }
  });

  it('what was given up is gone at once: no second question while the next week loads, nor back in the old one', async () => {
    serve();
    vi.mocked(api.getWeekPlan).mockImplementation((w) => (w === '2026-12-28' ? never() : Promise.resolve(weekOf(w) as never)));
    open('/plans');
    fireEvent.change(await screen.findByLabelText('Bids planned for Thu, Dec 24'), { target: { value: '77' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await answer('Discard changes');
    expect(screen.getByText('Week Dec 28, 2026 – Jan 2, 2027')).toBeTruthy();
    expect((screen.getByLabelText('Bids planned for Thu, Dec 24') as HTMLInputElement).value).toBe('');
    await click(link('Daily'));
    expect(question()).toBeNull();
  });

  it('leaving for another page asks once, and staying keeps the text', async () => {
    serve();
    const router = open('/home', '/plans?tab=daily');
    await typeStandup();
    for (const leave of [() => fireEvent.click(link('Home')), () => void router.navigate(-1)]) {
      await act(async () => leave());
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      await click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(question()).toBeNull());
      expect(standup()).toContain('my text');
    }
    fireEvent.click(link('Weekly'));
    await answer('Discard changes');
    await waitFor(() => expect(router.state.location.search).toBe('?week=2026-12-21'));
    expect(question()).toBeNull();
  });

  it('Back, Forward and the "Plans" link ask once; Cancel keeps text and URL, Discard goes', async () => {
    serve();
    const router = open('/plans?day=2026-12-21');
    await click(day('Tue'));
    await click(day('Wed'));
    await act(async () => { void router.navigate(-1); });
    expect(picked()).toMatch(/^Tue/); // nothing typed: nothing asked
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
    await waitFor(() => expect(picked()).toMatch(/^Mon/));
    await typeStandup();
    await act(async () => { void router.navigate(1); });
    await answer('Discard changes');
    await waitFor(() => expect(picked()).toMatch(/^Tue/));
    await typeStandup();
    fireEvent.click(link('Plans'));
    await answer('Discard changes');
    await waitFor(() => expect(isCurrent('Weekly')).toBe(true));
    expect(question()).toBeNull();
  });

  it('the "Plans" link to the URL already shown keeps typed bids, also after a week has ended', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T05:59:30Z')); // Sunday, just before midnight in Chicago
    serve();
    open('/plans');
    const note = () => screen.findByLabelText("Notes on this week's goals") as Promise<HTMLTextAreaElement>;
    fireEvent.change(await note(), { target: { value: 'my note' } });
    act(() => { vi.advanceTimersByTime(60_000); });
    await click(link('Plans'));
    expect(question()).toBeNull();
    expect((await note()).value).toContain('my note');
    fireEvent.click(screen.getByRole('button', { name: 'This week' }));
    await answer('Discard changes');
    await waitFor(() => expect(screen.getByText('Week Dec 28, 2026 – Jan 2, 2027')).toBeTruthy());
  });

  it('Discard clears the form also when the new URL shows the same week, day or goals', async () => {
    serve();
    open('/plans?week=2026-12-21');
    const note = () => screen.findByLabelText("Notes on this week's goals") as Promise<HTMLTextAreaElement>;
    fireEvent.change(await note(), { target: { value: 'my note' } });
    fireEvent.click(link('Plans'));
    await answer('Discard changes');
    expect((await note()).value).not.toContain('my note');
    await click(link('Daily'));
    expect(question()).toBeNull();
    expect(isCurrent('Daily')).toBe(true);
    cleanup();

    const daily = open('/plans?tab=daily');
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
    open('/plans?tab=daily');
    await typeStandup();
    let land = () => {};
    vi.mocked(api.putDayPlan).mockImplementation((d, body) => new Promise((ok) => {
      land = () => ok(dayOf(d, { ...body, submitted: true }) as never);
    }));
    await click(screen.getByRole('button', { name: 'Post standup' }));
    fireEvent.click(link('Weekly'));
    await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await act(async () => land());
    await waitFor(() => expect(question()).toBeNull());
    expect(screen.getByRole('button', { name: 'Edit standup' })).toBeTruthy();
    await click(link('Weekly'));
    expect(question()).toBeNull();
    expect(isCurrent('Weekly')).toBe(true);
  });

  it.each([['lands', true], ['fails', false]])('a week save that %s after its form was discarded still shows its result', async (_name, ok) => {
    serve();
    open('/plans?week=2026-12-21');
    const note = () => screen.findByLabelText("Notes on this week's goals") as Promise<HTMLTextAreaElement>;
    fireEvent.change(await note(), { target: { value: 'my note' } });
    let end = () => {};
    vi.mocked(api.putWeekPlan).mockImplementation(() => new Promise((yes, no) => { end = () => (ok ? yes(weekOf('2026-12-21') as never) : no(new Error('boom'))); }));
    await click(screen.getByRole('button', { name: 'Save my week' }));
    fireEvent.click(link('Plans'));
    await answer('Discard changes');
    toast.error.mockClear();
    if (ok) vi.mocked(api.getWeekPlan).mockImplementation(async (w) => weekOf(w, { recapNotes: 'my note' }) as never);
    await act(async () => end());
    if (ok) await waitFor(async () => expect((await note()).value).toContain('my note'));
    else expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('after a post the page asks nothing and the day reads Posted', async () => {
    serve();
    open('/plans?tab=daily');
    await typeStandup();
    const entry = { date: '2026-12-23', submitted: true, late: false, logged: true, goal: counts, done: counts, itemsDone: 0, itemsTotal: 0 };
    vi.mocked(api.putDayPlan).mockImplementation(async (d, body) => dayOf(d, { ...body, submitted: true }) as never);
    vi.mocked(api.getWeekPlan).mockImplementation(async (w) => weekOf(w, { days: [entry] }) as never);
    await click(screen.getByRole('button', { name: 'Post standup' }));
    await waitFor(() => expect(picked()).toBe('Wed, Dec 23, todayPosted'));
    await click(day('Tue'));
    expect(question()).toBeNull();
  });
});

describe('Report view=setup', () => {
  it('an admin opens the grid from the team table and Cancel goes back; view=setup renders the grid; staff with view=setup get their own board', async () => {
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
    expect(isCurrent('Weekly')).toBe(true);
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
      { userId: 'ana', name: 'Ana', plannedDays: 0, exists: true, goal: { bidsSelf: 0, bidsBidder: 0, interviewsSelf: interviews }, satGoal: null },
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

  it('the Daily tab asks too, then opens the team day and leaves the grid behind', async () => {
    auth.role = 'admin';
    serve();
    open('/plans?view=setup');
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    fireEvent.click(link('Daily'));
    await answer('Discard changes');
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-21' });
    expect(await screen.findByRole('heading', { name: 'Wed, Dec 23 standups' })).toBeTruthy();
  });
});

describe('Report person page', () => {
  const plan = weekOf('2026-12-14', { routines: [{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }] });
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-15T18:00:00Z')); // Tuesday of the week under test, noon in Chicago
  });

  it('shows the goal, the week table and the notes for a person, in that order, and no to-dos', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14');
    const goal = await screen.findByRole('heading', { name: 'Weekly goals' });
    const table = screen.getByRole('table', { name: 'Week plan and progress' });
    const notes = screen.getByLabelText("Notes on this week's goals");
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(goal, table)).toBe(true);
    expect(before(table, notes)).toBe(true);
    expect(screen.queryByText(/to-dos|Check inbox/i)).toBeNull();
  });

  const typeTuesday = async (value = '150') => {
    const input = (await screen.findByLabelText('Bids planned for Tue, Dec 15')) as HTMLInputElement;
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my week' }));
    return input;
  };

  it('saves the bids and the note through the week plan endpoint, sending the whole day map and no goals', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue({ ...plan, dayBids: { '2026-12-14': 100 } } as never);
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14');
    await typeTuesday();
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const [week, body] = vi.mocked(api.putWeekPlan).mock.calls[0];
    expect(week).toBe('2026-12-14');
    expect(body).toEqual({ dayBids: { '2026-12-14': 100, '2026-12-15': 150 }, recapNotes: '' }); // both days; no padded zeros
  });

  it('a saved week refreshes every view that shows it', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    const read: string[] = [];
    const keys = ['week-plan', 'day-plan', 'team-day', 'team-report', 'home-day', 'home-week'];
    function View({ k }: { k: string }) {
      useSWR([k, 'x'], () => { read.push(k); return 1; });
      return null;
    }
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        {keys.map((k) => <View key={k} k={k} />)}
        {app(routerAt('/plans'))}
      </SWRConfig>,
    );
    await screen.findByLabelText('Bids planned for Tue, Dec 15');
    read.length = 0;
    await typeTuesday();
    await waitFor(() => expect(read.toSorted()).toEqual(keys.toSorted()));
  });

  it('keeps what was typed when the save fails', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    vi.mocked(api.putWeekPlan).mockRejectedValue(new Error('boom'));
    open('/plans?week=2026-12-14');
    const input = await typeTuesday();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(input.value).toBe('150');
  });

  it("keeps a teammate's board read-only, but a day still opens", async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14&user=other');
    await screen.findByRole('table', { name: 'Week plan and progress' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /split evenly|save|write/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mon, Dec 14/ }));
    expect(await screen.findByRole('heading', { name: 'Mon, Dec 14 standup' })).toBeTruthy();
    expect(query()).toEqual({ tab: 'daily', week: '2026-12-14', user: 'other', day: '2026-12-14' });
  });

  it('a failed refresh says so, with Retry, above the week it keeps', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValueOnce(plan as never).mockRejectedValueOnce(new Error('boom')).mockResolvedValue(plan as never);
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14');
    await typeTuesday(); // a save reads the week again
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't refresh this week.");
    const table = screen.getByRole('table', { name: 'Week plan and progress' });
    expect(alert.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('shows the error state with Retry when the week fails to load', async () => {
    vi.mocked(api.getWeekPlan).mockRejectedValue(new Error('boom'));
    open('/plans?week=2026-12-14');
    expect(await screen.findByText("Couldn't load this week")).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});
