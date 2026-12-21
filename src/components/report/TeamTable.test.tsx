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
  goal: ZERO, done: ZERO, satGoal: null, recapNotes: '', bidsWeekday: 0, bidsSaturday: 0, standupsPosted: 0, ...over,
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
  vi.setSystemTime(new Date('2026-12-24T00:10:00Z')); // Wednesday, 6:10 PM in Chicago: three standups are due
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

  it('shows the four goals as done / goal, the standups and the notes', async () => {
    show([alice({ recapNotes: 'Lighter on Friday\nTwo final rounds' })]);
    const row = await cells('Alice');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Person', 'Bids Mon to Fri', 'Bids Saturday', 'Bidder bids', 'Interviews', 'Standups', 'Notes']);
    expect(row.slice(0, 5).map((c) => c.textContent)).toEqual(['595 / 1,000', '45 / 200', '155 / 300', '3 / 6', '1 of 3 posted']);
    expect(within(row[5]).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Lighter on Friday', 'Two final rounds']);
  });

  it('shows what a person with no goals did, without a goal', async () => {
    show([row('Bob', { bidsWeekday: 2, done: { ...ZERO, bidsSelf: 2 } })]);
    expect(await texts('Bob')).toEqual(['2', '0', '0', '0', '0 of 3 posted', 'None']);
  });

  it('reads a missing Saturday number as the even share, and 0 as no Saturday goal', async () => {
    show([row('Even', { goal: { ...ZERO, bidsSelf: 600 } }), row('Zero', { goal: { ...ZERO, bidsSelf: 600 }, satGoal: { bidsSelf: 0, bidsBidder: null } })]);
    expect((await texts('Even')).slice(0, 2)).toEqual(['0 / 500', '0 / 100']);
    expect((await texts('Zero')).slice(0, 2)).toEqual(['0 / 600', '0']);
  });

  it('says a week that has not started is not started', async () => {
    show([alice({ standupsPosted: 0 })], { week: '2026-12-28' });
    expect((await texts('Alice'))[4]).toBe('Not started');
  });

  it("counts the due standups of the week on screen, not of the one still loading", async () => {
    api.getTeamReport.mockImplementation((w: string) => (w === '2026-12-07'
      ? Promise.resolve({ weekStart: w, users: [alice()] })
      : new Promise(() => {})));
    wrap(<Harness to="2026-12-28" />);
    expect((await texts('Alice'))[4]).toBe('1 of 6 posted');
    fireEvent.click(screen.getByText('next'));
    expect((await texts('Alice'))[4]).toBe('1 of 6 posted');
  });

  it('counts a standup posted before 6 PM as due, and says when none is due yet', async () => {
    vi.setSystemTime(new Date('2026-12-21T20:00:00Z')); // Monday, 2 PM in Chicago
    show([alice(), row('Bob')]);
    expect((await texts('Alice'))[4]).toBe('1 of 1 posted');
    expect((await texts('Bob'))[4]).toBe('None due yet');
  });

  it('adds up the team in the last row', async () => {
    show([alice(), row('Bob', { goal: { ...ZERO, bidsSelf: 600 }, bidsWeekday: 5 }), row('Cy', { bidsSaturday: 10 })]);
    const head = await screen.findByRole('rowheader', { name: 'Team' });
    expect(head.closest('tfoot')).toBeTruthy();
    expect(await texts('Team')).toEqual(['600 / 1,500', '55 / 300', '155 / 300', '3 / 6', '', '']);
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
