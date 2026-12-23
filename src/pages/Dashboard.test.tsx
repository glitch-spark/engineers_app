// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/endpoints';
import DashboardPage from './Dashboard';

let role = 'staff';
let me = 'boss';
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: me, role } }) }));
vi.mock('../api/endpoints', () => ({ getTeamToday: vi.fn(), lookupUsers: vi.fn() }));
// own Home: no props; the admin's view of a person: who, and the picked day beside the real today
vi.mock('../components/home/MyHome', async () => {
  const { appToday } = await import('../lib/timezone');
  return {
    default: (p: { userId?: string; day?: string; readOnly?: boolean }) => (
      p.userId
        ? <div data-testid="person" data-readonly={p.readOnly ? 'yes' : 'no'}>{`${p.userId}|${p.day}|${appToday()}`}</div>
        : <div>my-home-stub</div>
    ),
  };
});


const users = [
  { _id: 'u1', name: 'Yuari', email: null, role: 'staff', isActive: true },
  { _id: 'u2', name: 'Puma', email: null, role: 'staff', isActive: true },
  { _id: 'u9', name: 'Gone', email: null, role: 'staff', isActive: false },
];
const people = [
  { userId: 'u1', name: 'Yuari', bids: { done: 183, target: 270 }, todos: { done: 1, total: 4 }, pending: 28, state: 'red' },
  { userId: 'u2', name: 'Puma', bids: { done: 186, target: 200 }, todos: { done: 1, total: 3 }, pending: 10, state: 'amber' },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-20T12:00:00-06:00')); // a Friday
  localStorage.clear();
  role = 'admin';
  me = 'boss';
  vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people } as never);
  vi.mocked(api.lookupUsers).mockResolvedValue({ users } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.restoreAllMocks(); });

function Where() {
  const { search } = useLocation();
  return <p data-testid="where">{search}</p>;
}
const renderIt = (url = '/dashboard') => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <MemoryRouter initialEntries={[url]}><DashboardPage /><Where /></MemoryRouter>
  </SWRConfig>,
);
const person = () => screen.findByTestId('person');
const picker = () => screen.findByLabelText('User') as Promise<HTMLSelectElement>;
const names = (el: HTMLSelectElement) => [...el.options].map((o) => o.text);

describe('Home', () => {
  it('staff land on their own Home with themselves picked in the User filter: no Week / Day picker, nothing to clear', async () => {
    role = 'staff';
    me = 'u1';
    renderIt();
    expect(screen.getByText('my-home-stub')).toBeTruthy();
    const user = await picker();
    await waitFor(() => expect(names(user)).toEqual(['Puma', 'Yuari'])); // no "Pick a person": someone is always picked
    expect(user.value).toBe('u1');
    expect(screen.queryByRole('group', { name: 'Week' })).toBeNull(); // their own Home is today's, as before
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(api.getTeamToday).not.toHaveBeenCalled();
  });

  it("staff can pick anyone and read their Home, read-only, on any day; picking themselves goes back to their own", async () => {
    role = 'staff';
    me = 'u1';
    renderIt();
    const user = await picker();
    await waitFor(() => expect(names(user)).toHaveLength(2));
    fireEvent.change(user, { target: { value: 'u2' } });
    const theirs = await person();
    expect(theirs.textContent).toBe('u2|2026-11-20|2026-11-20');
    expect(theirs.dataset.readonly).toBe('yes');
    expect(screen.getByTestId('where').textContent).toBe('?user=u2');
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
    fireEvent.change(user, { target: { value: 'u1' } });
    expect(await screen.findByText('my-home-stub')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(''); // themselves: nothing in the URL
  });

  it('staff: Clear goes back to their own Home; a link to themselves is their own Home', async () => {
    role = 'staff';
    me = 'u1';
    renderIt('/dashboard?user=u2&day=2026-11-18');
    expect((await person()).textContent).toBe('u2|2026-11-18|2026-11-20');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('my-home-stub')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('');
    cleanup();
    renderIt('/dashboard?user=u1');
    expect(await screen.findByText('my-home-stub')).toBeTruthy();
    expect(screen.queryByTestId('person')).toBeNull();
  });

  it("an admin's view of a person is not read-only (the result buttons stay theirs)", async () => {
    renderIt('/dashboard?user=u2');
    expect((await person()).dataset.readonly).toBe('no');
  });

  it("an admin sees the picked person's own Home on the picked day: one view, no switch", async () => {
    renderIt('/dashboard?user=u2&view=user'); // an old link's view is ignored
    expect((await person()).textContent).toBe('u2|2026-11-20|2026-11-20');
    expect(screen.queryByRole('radiogroup', { name: 'View' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
  });

  it('an admin gets a User filter at the top like other pages: the names at once, nobody picked, no cards of their own', async () => {
    renderIt();
    const user = await picker();
    await waitFor(() => expect(names(user)).toEqual(['Whole team', 'Puma', 'Yuari'])); // A–Z, the inactive one left out
    expect(user.value).toBe('');
    expect(within(screen.getByRole('group', { name: 'Filters' })).getByLabelText('User')).toBe(user);
    expect(screen.queryByRole('navigation', { name: 'People' })).toBeNull(); // no list down the side
    expect(screen.queryByTestId('person')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Me' })).toBeNull();
    expect(screen.queryByText('my-home-stub')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('says so, with a retry, when the names cannot be read', async () => {
    vi.mocked(api.lookupUsers).mockRejectedValueOnce(new Error('down'));
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(async () => expect(names(await picker())).toHaveLength(3));
  });

  it('picking a person puts them in the URL and loads their page', async () => {
    renderIt();
    const user = await picker();
    await waitFor(() => expect(names(user)).toHaveLength(3));
    fireEvent.change(user, { target: { value: 'u2' } });
    expect((await person()).textContent).toBe('u2|2026-11-20|2026-11-20');
    expect(screen.getByTestId('where').textContent).toBe('?user=u2');
    expect(user.value).toBe('u2');
  });

  it('an admin always lands on the whole team, not on the last person picked', async () => {
    renderIt('/dashboard?user=u2');
    await person();
    cleanup();
    renderIt();
    expect(await screen.findByRole('list', { name: 'Team' })).toBeTruthy();
    expect(screen.queryByTestId('person')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('');
  });

  const row = (name: RegExp) => screen.findByRole('link', { name });

  it('the team list: who needs attention first, why in words, and the numbers of the day', async () => {
    renderIt();
    expect((await row(/Yuari/)).textContent).toMatch(/Interview not marked.*183 of 270.*1 of 4.*28/);
    expect((await row(/Puma/)).textContent).toMatch(/Behind on bids, to-dos open.*186 of 200.*1 of 3.*10/);
    expect(screen.getByRole('heading', { name: 'Team · Today, Fri, Nov 20' })).toBeTruthy();
    expect(screen.getByText('1 with an unmarked interview')).toBeTruthy();
    expect(screen.getByText('1 with work left')).toBeTruthy();
    expect(api.getTeamToday).toHaveBeenCalledWith('2026-11-20');
  });

  it('bids are the total, with own and bidder bids apart under it', async () => {
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people: [
      { ...people[0], bids: { done: 208, target: 220, self: 138, selfTarget: 150, bidder: 70, bidderTarget: 70 } },
      { ...people[1], bids: { done: 46, target: 40, self: 6, selfTarget: null, bidder: 40, bidderTarget: 40 } },
    ] } as never);
    renderIt();
    expect((await row(/Yuari/)).textContent).toMatch(/208 of 220.*Self 138 of 150.*Bidder 70 of 70/);
    expect((await row(/Puma/)).textContent).toMatch(/46 of 40.*Self 6 · Bidder 40 of 40/);
  });

  it('a server that does not split the bids yet: only the total', async () => {
    renderIt();
    expect((await row(/Yuari/)).textContent).not.toMatch(/Self|Bidder/);
  });

  it('with no to-dos on the team there is no To-dos column', async () => {
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people: people.map((p) => ({ ...p, todos: { done: 0, total: 0 } })) } as never);
    renderIt();
    const puma = (await row(/Puma/)).textContent;
    expect(puma).toMatch(/Behind on bids.*186 of 200.*Waiting 10/);
    expect(puma).not.toContain('to-dos');
    expect(screen.queryByText(/To-dos/)).toBeNull();
  });

  it("week vs plan: Plans' pill as of the day, a dash on an older server", async () => {
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people: [
      { ...people[0], week: { bidsWeekday: 300, planSoFar: 400, goal: 500 } },
      { ...people[1], week: { bidsWeekday: 410, planSoFar: 400, goal: 500 } },
    ] } as never);
    renderIt();
    expect((await row(/Yuari/)).textContent).toMatch(/Week vs plan 100 behind.*Waiting 28/);
    expect((await row(/Puma/)).textContent).toContain('Week vs plan On plan');
    expect(screen.getByText('100 behind').className).toContain('badge-warning');
    cleanup();
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people } as never);
    renderIt();
    expect((await row(/Yuari/)).textContent).toMatch(/Week vs plan –/);
  });

  it('someone with no bid target is not "on track": the list says there is no target', async () => {
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people: [
      { ...people[0], state: 'green', bids: { done: 280, target: 270 } },
      { ...people[1], state: 'green', bids: { done: 20, target: null } },
    ] } as never);
    renderIt();
    expect((await row(/Yuari/)).textContent).toContain('On track');
    expect((await row(/Puma/)).textContent).toContain('No bid target');
    expect(screen.getByText('1 on track')).toBeTruthy();
    expect(screen.getByText('1 with no bid target')).toBeTruthy();
    expect(screen.queryByText('Everyone on track')).toBeNull();
  });

  it('before noon in New York short bids are not called behind (the server does not count them yet)', async () => {
    vi.setSystemTime(new Date('2026-11-20T09:00:00-05:00'));
    renderIt();
    const puma = (await row(/Puma/)).textContent;
    expect(puma).toContain('To-dos open');
    expect(puma).not.toContain('Behind');
  });

  it('a row opens the person on the picked day; "Whole team" goes back and keeps the day; focus follows', async () => {
    renderIt('/dashboard?day=2026-11-18');
    fireEvent.click(await row(/Puma/));
    expect((await person()).textContent).toBe('u2|2026-11-18|2026-11-20');
    expect(screen.getByTestId('where').textContent).toBe('?day=2026-11-18&user=u2');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Puma' }));
    fireEvent.click(screen.getByRole('link', { name: /Whole team/ }));
    expect(screen.getByTestId('where').textContent).toBe('?day=2026-11-18');
    expect(document.activeElement).toBe(await row(/Puma/));
  });

  it('a team list that cannot be read says so with Retry; people can still be picked', async () => {
    vi.mocked(api.getTeamToday).mockRejectedValueOnce(new Error('down'));
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await row(/Puma/)).toBeTruthy();
    expect(names(await picker())).toHaveLength(3);
  });

  it('nobody on the team yet: an empty state, not a blank card', async () => {
    vi.mocked(api.getTeamToday).mockResolvedValue({ day: '2026-11-20', people: [] });
    renderIt();
    expect(await screen.findByText('No team members yet')).toBeTruthy();
  });

  it("today is New York's, whatever the browser's zone: the server refuses a later day", async () => {
    vi.setSystemTime(new Date('2026-11-20T03:00:00Z')); // still Thu, Nov 19 in New York
    renderIt();
    await waitFor(() => expect(api.getTeamToday).toHaveBeenCalledWith('2026-11-19'));
  });

  it('a link with ?user= opens that person', async () => {
    renderIt('/dashboard?user=u1');
    await waitFor(() => expect(screen.getByTestId('person').textContent).toBe('u1|2026-11-20|2026-11-20'));
  });

  const where = () => screen.getByTestId('where').textContent;
  const shown = () => screen.getByTestId('person').textContent!.split('|').slice(1).join('|');
  const days = () => within(screen.getByRole('radiogroup', { name: 'Day' })).getAllByRole('radio') as HTMLInputElement[];
  const week = () => screen.getByRole('group', { name: 'Week' });
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

  it('the filter bar shows the week and its six days: today picked and labelled, nothing to clear, next week not offered', async () => {
    renderIt('/dashboard?user=u1');
    await person();
    expect(within(week()).getByText('Nov 16 – Nov 21')).toBeTruthy();
    expect(button('Next week').disabled).toBe(true);
    expect(button('Previous week').disabled).toBe(false);
    expect(days().map((d) => [d.getAttribute('aria-label'), d.checked, d.disabled, d.getAttribute('aria-current')])).toEqual([
      ['Mon, Nov 16', false, false, null], ['Tue, Nov 17', false, false, null], ['Wed, Nov 18', false, false, null],
      ['Thu, Nov 19', false, false, null], ['Fri, Nov 20', true, false, 'date'], ['Sat, Nov 21', false, true, null],
    ]);
    // one line per button, the same height as the other filters; today's reads "Today" where the others read the weekday
    const dayTexts = within(screen.getByRole('radiogroup', { name: 'Day' })).getAllByRole('radio').map((r) => r.parentElement!.textContent);
    expect(dayTexts).toEqual(['Mon16', 'Tue17', 'Wed18', 'Thu19', 'Today20', 'Sat21']);
    // The week is the app's one week navigator (WeekStepper), as tall as the other filters.
    expect(screen.getByRole('group', { name: 'Week' }).lastElementChild!.className).toContain('h-[38px]');
    expect(screen.getByRole('radio', { name: 'Mon, Nov 16' }).parentElement!.querySelector('[data-control]')!.className).toContain('h-[38px]');
    expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull();
    expect(shown()).toBe('2026-11-20|2026-11-20');
    expect(screen.queryByLabelText('Day', { selector: 'select' })).toBeNull(); // the Today / Yesterday select is gone
  });

  it('days still to come cannot be picked', async () => {
    vi.setSystemTime(new Date('2026-11-18T12:00:00-06:00')); // a Wednesday
    renderIt('/dashboard?user=u1');
    await person();
    expect(days().map((d) => [d.checked, d.disabled, d.getAttribute('aria-current')])).toEqual([
      [false, false, null], [false, false, null], [true, false, 'date'], [false, true, null], [false, true, null], [false, true, null],
    ]);
  });

  it('picking a day puts it in the URL and on the page; Back to today shows only then and returns', async () => {
    renderIt('/dashboard?user=u1');
    await person();
    fireEvent.click(screen.getByRole('radio', { name: 'Wed, Nov 18' }));
    await waitFor(() => expect(shown()).toBe('2026-11-18|2026-11-20'));
    expect(where()).toBe('?user=u1&day=2026-11-18');
    expect(days().map((d) => d.checked)).toEqual([false, false, true, false, false, false]);
    fireEvent.click(button('Back to today'));
    expect(where()).toBe('?user=u1');
    expect(shown()).toBe('2026-11-20|2026-11-20');
    expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull();
  });

  it('Previous week picks that week\'s Saturday, any number of weeks back; Next week comes back and picks today in the current week', async () => {
    renderIt('/dashboard?user=u1');
    await person();
    fireEvent.click(button('Previous week'));
    expect(where()).toBe('?user=u1&day=2026-11-14');
    expect(within(week()).getByText('Nov 9 – Nov 14')).toBeTruthy();
    expect(days().map((d) => [d.getAttribute('aria-label'), d.checked, d.disabled, d.getAttribute('aria-current')])).toEqual([
      ['Mon, Nov 9', false, false, null], ['Tue, Nov 10', false, false, null], ['Wed, Nov 11', false, false, null],
      ['Thu, Nov 12', false, false, null], ['Fri, Nov 13', false, false, null], ['Sat, Nov 14', true, false, null],
    ]);
    expect(button('Next week').disabled).toBe(false);
    expect(button('Back to today')).toBeTruthy();
    fireEvent.click(button('Previous week'));
    expect(where()).toBe('?user=u1&day=2026-11-07');
    expect(within(week()).getByText('Nov 2 – Nov 7')).toBeTruthy();
    fireEvent.click(button('Next week'));
    expect(where()).toBe('?user=u1&day=2026-11-14');
    fireEvent.click(button('Next week'));
    expect(where()).toBe('?user=u1');
    expect(shown()).toBe('2026-11-20|2026-11-20');
    expect(button('Next week').disabled).toBe(true);
  });

  it('Clear resets the person and the day, and shows whenever either is set', async () => {
    renderIt('/dashboard?user=u1&day=2026-11-18');
    await person();
    fireEvent.click(button('Clear'));
    expect(where()).toBe('');
    expect(screen.queryByTestId('person')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Mon, Nov 16' }));
    expect(where()).toBe('?day=2026-11-16');
    expect(button('Clear')).toBeTruthy();
  });

  it.each([
    ['day=2026-11-18', '2026-11-18', '?user=u1&day=2026-11-18'],
    ['day=yesterday', '2026-11-19', '?user=u1&day=yesterday'], // an old link
    ['day=2026-11-03', '2026-11-03', '?user=u1&day=2026-11-03'], // weeks back
    ['day=2026-11-15', '2026-11-14', '?user=u1&day=2026-11-15'], // a Sunday: its week's Saturday
    ['day=2026-11-21', '2026-11-20', '?user=u1&day=2026-11-21'], // the future: today
    ['day=2027-01-04', '2026-11-20', '?user=u1&day=2027-01-04'],
    ['day=nonsense', '2026-11-20', '?user=u1&day=nonsense'], // malformed: today
    ['day=2026-13-45', '2026-11-20', '?user=u1&day=2026-13-45'],
    ['day=2026-02-30', '2026-11-20', '?user=u1&day=2026-02-30'],
  ])('a link with ?%s shows %s', async (query, day, url) => {
    renderIt(`/dashboard?user=u1&${query}`);
    await person();
    expect(shown()).toBe(`${day}|2026-11-20`);
    expect(where()).toBe(url); // a link is not rewritten on arrival
    expect(days().filter((d) => d.checked).map((d) => d.value)).toEqual([day]);
    expect(!!screen.queryByRole('button', { name: 'Back to today' })).toBe(day !== '2026-11-20');
  });

  it('on a Sunday the week just ended shows with its Saturday picked: every day can be picked, none is today, nothing to go back to', async () => {
    vi.setSystemTime(new Date('2026-11-22T12:00:00-06:00')); // a Sunday
    renderIt('/dashboard?user=u1');
    await person();
    expect(shown()).toBe('2026-11-21|2026-11-22');
    expect(within(week()).getByText('Nov 16 – Nov 21')).toBeTruthy();
    expect(days().map((d) => [d.checked, d.disabled, d.getAttribute('aria-current')])).toEqual([
      [false, false, null], [false, false, null], [false, false, null], [false, false, null], [false, false, null], [true, false, null],
    ]);
    expect(button('Next week').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeNull(); // the person
    fireEvent.click(screen.getByRole('radio', { name: 'Thu, Nov 19' }));
    expect(where()).toBe('?user=u1&day=2026-11-19');
    fireEvent.click(button('Back to today'));
    expect(where()).toBe('?user=u1');
  });
});
