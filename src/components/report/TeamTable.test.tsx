// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';
import type { TeamRow } from '../../api/endpoints';

const api = vi.hoisted(() => ({ getTeamReport: vi.fn() }));
vi.mock('../../api/endpoints', () => api);

import TeamTable from './TeamTable';

const WEEK = '2026-12-21';
const ZERO = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const row = (name: string, over: Partial<TeamRow> = {}): TeamRow => ({
  userId: name, name, email: `${name}@x.com`, hasWeeklyPlan: true, lastLoggedDate: null, itemsDone: 0, itemsTotal: 0,
  goal: ZERO, done: ZERO, satGoal: null, recapNotes: '', bidsWeekday: 0, bidsSaturday: 0, planSoFar: 0, today: null, standupsPosted: 0, ...over,
});
const alice = (over: Partial<TeamRow> = {}) => row('Alice', {
  goal: { ...ZERO, bidsSelf: 1200, bidsBidder: 300, interviewsSelf: 6 }, satGoal: { bidsSelf: 200, bidsBidder: null },
  done: { ...ZERO, bidsSelf: 640, bidsBidder: 155, interviewsSelf: 2, interviewsCaller: 1 },
  bidsWeekday: 595, bidsSaturday: 45, standupsPosted: 1, ...over,
});

const wrap = (ui: React.ReactElement) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>{ui}</SWRConfig>,
);
const noop = () => {};
const show = (users: TeamRow[], props: Partial<Parameters<typeof TeamTable>[0]> = {}) => {
  api.getTeamReport.mockImplementation(async (weekStart: string) => ({ weekStart, users }));
  return wrap(<TeamTable week={WEEK} onOpenUser={noop} canEdit={false} onEdit={noop} {...props} />);
};
const cells = async (name: string) =>
  within((await screen.findByRole('rowheader', { name })).closest('tr') as HTMLElement).getAllByRole('cell');
const texts = async (name: string) => (await cells(name)).map((c) => c.textContent);

function Harness({ to = '2026-12-14' }: { to?: string }) {
  const [week, setWeek] = useState('2026-12-07');
  return (
    <>
      <button onClick={() => setWeek(to)}>next</button>
      <TeamTable week={week} onOpenUser={noop} canEdit={false} onEdit={noop} />
    </>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T00:10:00Z')); // Wednesday, 6:10 PM in Chicago
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('TeamTable', () => {
  it('a failed step to another week shows the error with Retry, not the previous week as this one', async () => {
    api.getTeamReport.mockImplementation((w: string) => (w === '2026-12-07'
      ? Promise.resolve({ weekStart: w, users: [alice()] })
      : Promise.reject(new TypeError('Failed to fetch'))));
    wrap(<Harness />);
    expect(await screen.findByText('Alice')).toBeTruthy();
    fireEvent.click(screen.getByText('next'));
    expect(await screen.findByText("Couldn't load the team")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText('Alice')).toBeNull();
  });

  it('a failed refresh says so, with Retry, above the table it keeps', async () => {
    let refresh: () => Promise<unknown> = async () => {};
    function Refresh() {
      const { mutate } = useSWRConfig();
      refresh = () => mutate(() => true);
      return null;
    }
    api.getTeamReport.mockImplementation(async (weekStart: string) => ({ weekStart, users: [alice()] }));
    wrap(<><Refresh /><TeamTable week={WEEK} onOpenUser={noop} canEdit={false} onEdit={noop} /></>);
    await cells('Alice');
    api.getTeamReport.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(async () => { await refresh().catch(() => {}); });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain("Couldn't refresh the team.");
    expect(alert.compareDocumentPosition(screen.getByText('Alice')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Alice')).toBeTruthy();
  });

  it('shows weekday bids, plan pill, today, bidder and interviews, and no notes column', async () => {
    show([alice({ planSoFar: 835, today: { date: '2026-12-24', done: 60, target: 132 } })]);
    const row = await cells('Alice');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Person', 'Weekday bids', 'vs plan', 'Today', 'Bidder bids', 'Interviews']);
    expect(row.map((c) => c.textContent)).toEqual(['595 / 1,000', '240 behind', '60 / 132', '155 / 300', '3 / 6']);
  });

  it('words the pill: behind, ahead, on plan, no goal; plan so far 0 is on plan', async () => {
    const goal = { ...ZERO, bidsSelf: 1200 };
    show([
      row('Behind', { goal, bidsWeekday: 100, planSoFar: 340 }),
      row('Ahead', { goal, bidsWeekday: 390, planSoFar: 340 }),
      row('Near', { goal, bidsWeekday: 335, planSoFar: 340 }),
      row('Fresh', { goal, bidsWeekday: 0, planSoFar: 0 }),
      row('Early', { goal, bidsWeekday: 4, planSoFar: 0 }),
      row('Nogoal', { bidsWeekday: 7 }),
    ]);
    const pill = async (n: string) => (await texts(n))[1];
    expect(await pill('Behind')).toBe('240 behind');
    expect(await pill('Ahead')).toBe('50 ahead');
    expect(await pill('Near')).toBe('On plan');
    expect(await pill('Fresh')).toBe('On plan');
    expect(await pill('Early')).toBe('4 ahead');
    expect(await pill('Nogoal')).toBe('No goal set');
  });

  it('treats exactly 5% of the plan so far as on plan, one more as ahead or behind', async () => {
    const goal = { ...ZERO, bidsSelf: 1200 };
    show([357, 358, 323, 322].map((d) => row(`D${d}`, { goal, bidsWeekday: d, planSoFar: 340 })));
    expect((await texts('D357'))[1]).toBe('On plan');
    expect((await texts('D358'))[1]).toBe('18 ahead');
    expect((await texts('D323'))[1]).toBe('On plan');
    expect((await texts('D322'))[1]).toBe('18 behind');
  });

  it('sorts the most behind first, people with no goal last, ties by name', async () => {
    const goal = { ...ZERO, bidsSelf: 1200 };
    show([
      row('Zed', { goal, bidsWeekday: 100, planSoFar: 100 }),
      row('Nogoal'),
      row('Ahead', { goal, bidsWeekday: 300, planSoFar: 100 }),
      row('Amy', { goal, bidsWeekday: 100, planSoFar: 100 }),
      row('Behind', { goal, bidsWeekday: 0, planSoFar: 100 }),
    ]);
    await cells('Zed');
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(
      ['Behind', 'Amy', 'Zed', 'Ahead', 'Nogoal', 'Team']);
  });

  it('shows "—" for Today when there is none, and totals Today over the rows that have it', async () => {
    show([
      alice({ today: { date: '2026-12-24', done: 60, target: 132 } }),
      row('Bob', { today: { date: '2026-12-24', done: 10, target: 100 } }),
      row('Cy'),
    ]);
    expect((await texts('Cy'))[2]).toBe('—');
    expect((await texts('Team'))[2]).toBe('70 / 232');
  });

  it('shows what a person with no goals did, without a goal', async () => {
    show([row('Bob', { bidsWeekday: 2, done: { ...ZERO, bidsSelf: 2 } })]);
    expect(await texts('Bob')).toEqual(['2', 'No goal set', '—', '0', '0']);
  });

  it('adds up the team in the last row, vs plan empty', async () => {
    show([alice(), row('Bob', { goal: { ...ZERO, bidsSelf: 600 }, bidsWeekday: 5 }), row('Cy', { bidsSaturday: 10 })]);
    const head = await screen.findByRole('rowheader', { name: 'Team' });
    expect(head.closest('tfoot')).toBeTruthy();
    expect(await texts('Team')).toEqual(['600 / 1,500', '', '—', '155 / 300', '3 / 6']);
  });

  describe('week notes', () => {
    const noted = () => show([alice({ recapNotes: 'Lighter on Friday\nTwo final rounds' }), row('Bob')]);

    it('previews the first line with "+1", and a person with no note has no button', async () => {
      noted();
      const btn = await screen.findByRole('button', { name: 'Show goals of Alice' });
      expect(btn.textContent).toContain('+1');
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      expect(within((await screen.findByRole('rowheader', { name: /Bob/ }))).getAllByRole('button')).toHaveLength(1);
    });

    it('click expands the full note in a row under the person, and "Hide goals" collapses it, focus kept', async () => {
      noted();
      const btn = await screen.findByRole('button', { name: 'Show goals of Alice' });
      btn.focus();
      fireEvent.click(btn);
      expect(btn.textContent).toContain('Hide goals');
      expect(btn.getAttribute('aria-label')).toBe('Hide goals of Alice');
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(btn);
      const items = screen.getAllByRole('listitem');
      expect(items.map((l) => l.textContent)).toEqual(['Lighter on Friday', 'Two final rounds']);
      expect(items[0].closest('td')?.colSpan).toBe(6);
      fireEvent.click(btn);
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
      expect(btn.getAttribute('aria-expanded')).toBe('false');
    });

    it('shows an icon per goal once the week standup is posted', async () => {
      show([alice({ recapNotes: 'Lighter on Friday\nTwo final rounds', standupGoals: [
        { text: 'Lighter on Friday', mark: 'done' }, { text: 'Two final rounds', mark: 'not' },
      ] })]);
      fireEvent.click(await screen.findByRole('button', { name: 'Show goals of Alice' }));
      const items = screen.getAllByRole('listitem');
      expect(items.map((l) => l.textContent)).toEqual(['✓Lighter on Friday', '✕Two final rounds']);
      expect(within(items[0]).getByRole('img', { name: 'Done' })).toBeTruthy();
      expect(within(items[1]).getByRole('img', { name: 'Not done' })).toBeTruthy();
    });

    it('lists the current note lines: a line added after the post has no icon, a deleted one is gone', async () => {
      show([alice({ recapNotes: 'Lighter on Friday\nAdded later', standupGoals: [
        { text: 'Lighter on Friday', mark: 'partly' }, { text: 'Deleted since', mark: 'done' },
      ] })]);
      fireEvent.click(await screen.findByRole('button', { name: 'Show goals of Alice' }));
      const items = screen.getAllByRole('listitem');
      expect(items.map((l) => l.textContent)).toEqual(['Lighter on Friday', 'Added later']);
      expect(within(items[0]).getByRole('img', { name: 'Partly done' })).toBeTruthy();
      expect(within(items[1]).queryByRole('img')).toBeNull();
    });

    it('a goal line written twice is listed once', async () => {
      show([alice({ recapNotes: 'Lighter on Friday\nLighter on Friday\nTwo final rounds', standupGoals: [
        { text: 'Lighter on Friday', mark: 'done' }, { text: 'Two final rounds', mark: 'not' },
      ] })]);
      fireEvent.click(await screen.findByRole('button', { name: 'Show goals of Alice' }));
      expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['✓Lighter on Friday', '✕Two final rounds']);
      expect(screen.getByRole('list', { name: 'Goals this week of Alice' })).toBeTruthy();
    });

    it('a goal line written twice is listed once before the week standup is posted too', async () => {
      show([alice({ recapNotes: 'Lighter on Friday\nLighter on Friday\nTwo final rounds' })]);
      fireEvent.click(await screen.findByRole('button', { name: 'Show goals of Alice' }));
      expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Lighter on Friday', 'Two final rounds']);
    });

    it('"Show all goals" expands every note, "Hide goals" closes them', async () => {
      noted();
      const all = await screen.findByRole('button', { name: 'Show all goals' });
      fireEvent.click(all);
      expect(all.textContent).toBe('Hide goals');
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      fireEvent.click(all);
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
      expect(all.textContent).toBe('Show all goals');
    });
  });

  it('offers "Set weekly goals" only to someone who can edit, also while the table loads', async () => {
    show([alice()]);
    await cells('Alice');
    expect(screen.queryByRole('button', { name: 'Set weekly goals' })).toBeNull();
    cleanup();
    const onEdit = vi.fn();
    api.getTeamReport.mockReturnValue(new Promise(() => {}));
    wrap(<TeamTable week={WEEK} onOpenUser={noop} canEdit onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Set weekly goals' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('says so when there are no teammates', async () => {
    show([]);
    expect(await screen.findByText('No teammates yet')).toBeTruthy();
  });

  it('opens a person from a real, focusable button in the name cell', async () => {
    const onOpenUser = vi.fn();
    const { container } = show([alice()], { onOpenUser });
    const btn = await screen.findByRole('button', { name: 'Alice' });
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.closest('th')).toBeTruthy();
    expect(btn.tabIndex).toBe(0);
    fireEvent.click(btn);
    expect(onOpenUser).toHaveBeenCalledTimes(1);
    expect(onOpenUser).toHaveBeenCalledWith('Alice');
    // The row itself has no click handler.
    fireEvent.click(container.querySelector('tbody tr') as HTMLElement);
    expect(onOpenUser).toHaveBeenCalledTimes(1);
    // A native button is operable by Enter/Space and takes focus; jsdom can't synthesise Enter into a click.
    btn.focus();
    expect(document.activeElement).toBe(btn);
  });
});
