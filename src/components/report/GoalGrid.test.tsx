// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import useSWR, { SWRConfig, unstable_serialize } from 'swr';
import * as api from '../../api/endpoints';
import type { TeamWeekUser } from '../../api/endpoints';
import GoalGrid from './GoalGrid';

vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), getTeamWeek: vi.fn(), putTeamWeek: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), action: vi.fn(), success: vi.fn(), warn: vi.fn(), dismiss: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<typeof import('../../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});
const getTeamWeek = vi.mocked(api.getTeamWeek);
const putTeamWeek = vi.mocked(api.putTeamWeek);

const WEEK = '2026-11-23';
const person = (userId: string, name: string, over: Partial<TeamWeekUser> = {}): TeamWeekUser => ({
  userId, name, plannedDays: 0, exists: true, goal: { bidsSelf: 0, bidsBidder: 0, interviewsSelf: 0 }, satGoal: null, ...over,
});
// Mon–Fri 600 + 400, Saturday 100 + 100, bidder 300 + 200, interviews 4 + 2.
const team = (): TeamWeekUser[] => [
  person('a', 'Ana Torres', { plannedDays: 6, goal: { bidsSelf: 700, bidsBidder: 300, interviewsSelf: 4 }, satGoal: { bidsSelf: 100, bidsBidder: null } }),
  person('b', 'Ben Ruiz', { plannedDays: 0, goal: { bidsSelf: 500, bidsBidder: 200, interviewsSelf: 2 }, satGoal: { bidsSelf: 100, bidsBidder: null } }),
];
const serve = (now: TeamWeekUser[], prev: TeamWeekUser[] = team()) =>
  getTeamWeek.mockImplementation(async (w) => ({ weekStart: w, users: w === WEEK ? now : prev }));

const onCancel = vi.fn();
const onSaved = vi.fn();
const show = (onDirtyChange?: (d: boolean) => void) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 }}>
      <GoalGrid week={WEEK} onDirtyChange={onDirtyChange} onCancel={onCancel} onSaved={onSaved} />
    </SWRConfig>,
  );
const ready = () => screen.findByRole('rowheader', { name: /Ana Torres/ });
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const saveBtn = () => screen.getByRole('button', { name: 'Save goals' }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  serve(team());
  putTeamWeek.mockImplementation(async (_w, rows) => ({ results: rows.map((r) => ({ userId: r.userId, ok: true, error: null })) }));
});
afterEach(cleanup);

describe('GoalGrid', () => {
  it('shows four number columns and the team totals', async () => {
    show();
    await ready();
    expect(input('Ana Torres Bids Mon to Fri').value).toBe('600');
    expect(input('Ana Torres Bids Saturday').value).toBe('100');
    expect(input('Ana Torres Bidder bids').value).toBe('300');
    expect(input('Ana Torres Interviews').value).toBe('4');
    const team = within(screen.getByRole('rowheader', { name: 'Team' }).closest('tr') as HTMLElement);
    expect(team.getAllByRole('cell').map((c) => c.textContent)).toEqual(['1,000', '200', '500', '6', '1,200', '']);
    expect(screen.getByRole('columnheader', { name: 'All own bids' })).toBeTruthy();
  });

  it('shows an unedited Saturday share as the even split, and does not send it', async () => {
    serve([person('a', 'Ana Torres', { goal: { bidsSelf: 600, bidsBidder: 0, interviewsSelf: 0 } })]);
    show();
    await ready();
    expect(input('Ana Torres Bids Saturday').value).toBe('100');
    expect(input('Ana Torres Bids Mon to Fri').value).toBe('500');
    expect(screen.getByText('even split until edited')).toBeTruthy();
    type('Ana Torres Interviews', '3');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalled());
    const [, rows] = putTeamWeek.mock.calls[0];
    expect(rows).toEqual([{ userId: 'a', goal: { bidsSelf: 600, bidsBidder: 0, interviewsSelf: 3 } }]);
    expect('satGoal' in rows[0]).toBe(false);
  });

  it('marks a number that changed since last week', async () => {
    const prev = team();
    prev[0] = { ...prev[0], goal: { ...prev[0].goal, bidsSelf: 1000 } }; // Mon–Fri 900
    serve(team(), prev);
    show();
    await ready();
    const cell = input('Ana Torres Bids Mon to Fri').closest('td') as HTMLElement;
    expect(within(cell).getByText('was 900')).toBeTruthy();
    expect(cell.title).toBe('Last week: 900');
    expect(screen.getAllByText(/^was /)).toHaveLength(1);
  });

  it('sets a column for everyone, and the change can be undone', async () => {
    show();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Bidder bids/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Set for everyone' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Number'), { target: { value: '150' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(input('Ana Torres Bidder bids').value).toBe('150');
    expect(input('Ben Ruiz Bidder bids').value).toBe('150');
    expect(toast.action).toHaveBeenCalledTimes(1);
    const [, label, undo] = toast.action.mock.calls[0];
    expect(label).toBe('Undo');
    undo();
    await waitFor(() => expect(input('Ana Torres Bidder bids').value).toBe('300'));
    expect(input('Ben Ruiz Bidder bids').value).toBe('200');
  });

  it('copies last week into every row', async () => {
    const prev = [
      person('a', 'Ana Torres', { goal: { bidsSelf: 350, bidsBidder: 50, interviewsSelf: 1 }, satGoal: { bidsSelf: 50, bidsBidder: null } }),
      person('b', 'Ben Ruiz', { goal: { bidsSelf: 250, bidsBidder: 20, interviewsSelf: 9 }, satGoal: { bidsSelf: 50, bidsBidder: null } }),
    ];
    serve(team(), prev);
    show();
    await ready();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Copy last week' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Copy last week' }));
    expect(input('Ana Torres Bids Mon to Fri').value).toBe('300');
    expect(input('Ana Torres Bids Saturday').value).toBe('50');
    expect(input('Ben Ruiz Bidder bids').value).toBe('20');
    expect(input('Ben Ruiz Interviews').value).toBe('9');
    expect(toast.action).toHaveBeenCalledWith(expect.any(String), 'Undo', expect.any(Function));
  });

  it('sends only the rows the admin edited', async () => {
    show();
    await ready();
    type('Ben Ruiz Bidder bids', '250');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalledTimes(1));
    expect(putTeamWeek).toHaveBeenCalledWith(WEEK, [{ userId: 'b', goal: { bidsSelf: 500, bidsBidder: 250, interviewsSelf: 2 } }]);
  });

  it('keeps typed numbers and names the person when a row fails', async () => {
    putTeamWeek.mockImplementationOnce(async (_w, rows) => ({
      results: rows.map((r) => (r.userId === 'a' ? { userId: 'a', ok: false, error: 'Locked' } : { userId: r.userId, ok: true, error: null })),
    }));
    show();
    await ready();
    type('Ana Torres Bids Mon to Fri', '1200');
    type('Ben Ruiz Bidder bids', '250');
    fireEvent.click(saveBtn());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Ana Torres');
    expect(alert.textContent).not.toContain('Ben Ruiz');
    expect(input('Ana Torres Bids Mon to Fri').value).toBe('1200');
    // retry: only the failed row goes again
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalledTimes(2));
    expect(putTeamWeek.mock.calls[1][1].map((r) => r.userId)).toEqual(['a']);
  });

  it('is not dirty on first paint when carry-over drafts have numbers, until the admin types', async () => {
    serve([person('a', 'Ana Torres', { exists: false, goal: { bidsSelf: 700, bidsBidder: 300, interviewsSelf: 4 }, satGoal: { bidsSelf: 100, bidsBidder: null } })]);
    const onDirty = vi.fn();
    show(onDirty);
    await ready();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(onDirty).not.toHaveBeenCalledWith(true);
    type('Ana Torres Interviews', '5');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('lets the admin save untouched carry-over rows, and sends them', async () => {
    serve([person('a', 'Ana Torres', { exists: false, goal: { bidsSelf: 700, bidsBidder: 300, interviewsSelf: 4 }, satGoal: { bidsSelf: 100, bidsBidder: null } })]);
    show();
    await ready();
    expect(saveBtn().disabled).toBe(false);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalled());
    expect(putTeamWeek.mock.calls[0][1].map((r) => r.userId)).toEqual(['a']);
  });

  it('re-reads on focus while only untouched carry-over rows are present', async () => {
    const draft = (bids: number) => [person('a', 'Ana Torres', { exists: false, goal: { bidsSelf: bids, bidsBidder: 0, interviewsSelf: 0 }, satGoal: { bidsSelf: 100, bidsBidder: null } })];
    serve(draft(700));
    show();
    await ready();
    expect(input('Ana Torres Bids Mon to Fri').value).toBe('600');
    serve(draft(900));
    fireEvent.focus(window);
    await waitFor(() => expect(input('Ana Torres Bids Mon to Fri').value).toBe('800'));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('says who has not planned their days yet', async () => {
    serve([...team(), person('c', 'Cy Lee', { plannedDays: 3, goal: { bidsSelf: 60, bidsBidder: 0, interviewsSelf: 0 } }), person('d', 'Di Ng', { exists: false })]);
    show();
    await ready();
    const plan = (n: RegExp) => within(screen.getByRole('rowheader', { name: n }).closest('tr') as HTMLElement);
    expect(plan(/Ana/).getByText('All six days planned')).toBeTruthy();
    expect(plan(/Ben/).getByText('No days planned yet')).toBeTruthy();
    expect(plan(/Cy/).getByText('3 of 6 days planned')).toBeTruthy();
    expect(plan(/Di/).getByText('—')).toBeTruthy();
  });

  it('disables Save goals until something changes', async () => {
    const dirty = vi.fn();
    show(dirty);
    await ready();
    expect(saveBtn().disabled).toBe(true);
    expect(screen.getByText('Saved')).toBeTruthy();
    type('Ana Torres Interviews', '5');
    expect(saveBtn().disabled).toBe(false);
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(dirty).toHaveBeenLastCalledWith(true);
    type('Ana Torres Interviews', '4');
    expect(saveBtn().disabled).toBe(true);
  });

  it('pins Saturday at the number on screen when Mon to Fri is edited while Saturday is the even share', async () => {
    serve([person('a', 'Ana Torres', { goal: { bidsSelf: 600, bidsBidder: 0, interviewsSelf: 0 } })]);
    show();
    await ready();
    type('Ana Torres Bids Mon to Fri', '400');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalled());
    expect(putTeamWeek.mock.calls[0][1]).toEqual([
      { userId: 'a', goal: { bidsSelf: 500, bidsBidder: 0, interviewsSelf: 0 }, satGoal: { bidsSelf: 100, bidsBidder: null } },
    ]);
  });

  it('keeps a late-arriving teammate\'s other numbers when one cell is typed', async () => {
    putTeamWeek.mockImplementationOnce(async (_w, rows) => ({ results: rows.map((r) => ({ userId: r.userId, ok: false, error: 'Locked' })) }));
    show();
    await ready();
    type('Ana Torres Interviews', '9');
    serve([...team(), person('c', 'Cy Lee', { goal: { bidsSelf: 60, bidsBidder: 40, interviewsSelf: 3 }, satGoal: { bidsSelf: 10, bidsBidder: null } })]);
    fireEvent.click(saveBtn()); // fails: Ana stays unsaved, and the re-read brings Cy in
    await screen.findByRole('rowheader', { name: /Cy Lee/ });
    type('Cy Lee Bids Mon to Fri', '70');
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalledTimes(2));
    const cy = putTeamWeek.mock.calls[1][1].find((r) => r.userId === 'c');
    expect(cy?.goal).toEqual({ bidsSelf: 80, bidsBidder: 40, interviewsSelf: 3 });
  });

  it('says so when last week could not be read', async () => {
    getTeamWeek.mockImplementation(async (w) => {
      if (w !== WEEK) throw new Error('boom');
      return { weekStart: w, users: team() };
    });
    show();
    await ready();
    expect(await screen.findByText("Last week couldn't be loaded.")).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Copy last week' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('drops a failed row\'s message once its number is changed', async () => {
    putTeamWeek.mockImplementationOnce(async () => ({ results: [{ userId: 'a', ok: false, error: 'Locked' }] }));
    show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    await screen.findByRole('alert');
    type('Ana Torres Interviews', '4');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('caps a pasted number at seven digits', async () => {
    show();
    await ready();
    type('Ben Ruiz Interviews', '123456789012');
    expect(input('Ben Ruiz Interviews').value).toBe('1234567');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(putTeamWeek).toHaveBeenCalled());
    expect(putTeamWeek.mock.calls[0][1][0].goal.interviewsSelf).toBe(1234567);
  });

  it('takes the first digits of a decimal, never joins them', async () => {
    show();
    await ready();
    type('Ben Ruiz Interviews', '1.5');
    expect(input('Ben Ruiz Interviews').value).toBe('1');
  });

  it('shows the error state with Retry when the team read fails', async () => {
    getTeamWeek.mockRejectedValueOnce(new Error('boom'));
    show();
    expect(await screen.findByText("Couldn't load the team")).toBeTruthy();
    serve(team());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await ready();
  });

  it('Cancel calls onCancel and saves nothing', async () => {
    show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(putTeamWeek).not.toHaveBeenCalled();
  });

  it('can be cancelled when the team read fails', async () => {
    getTeamWeek.mockRejectedValue(new Error('boom'));
    show();
    await screen.findByText("Couldn't load the team");
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('calls onSaved once every row saved', async () => {
    show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('stays open (no onSaved) when a row failed, or the whole save did', async () => {
    putTeamWeek.mockImplementationOnce(async () => ({ results: [{ userId: 'a', ok: false, error: 'Locked' }] }));
    show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('Ana Torres');
    putTeamWeek.mockRejectedValueOnce(new Error('boom'));
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    expect(await screen.findByText("Couldn't save the goals.")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('starts on the first number, unless focus is already somewhere', async () => {
    show();
    await ready();
    expect(document.activeElement).toBe(input('Ana Torres Bids Mon to Fri'));
    cleanup();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();
    show();
    await ready();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('a save that lands after the grid closed does not call onSaved (it would close the next week)', async () => {
    let land = () => {};
    putTeamWeek.mockImplementationOnce((_w, rows) => new Promise((done) => {
      land = () => done({ results: rows.map((r) => ({ userId: r.userId, ok: true, error: null })) });
    }));
    const { rerender } = show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    rerender(<SWRConfig value={{}}>closed</SWRConfig>); // the cache outlives the grid, as in the app
    land();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('a save that fails after the grid closed says so in a toast', async () => {
    let fail = () => {};
    putTeamWeek.mockImplementationOnce(() => new Promise((_ok, no) => { fail = () => no(new Error('boom')); }));
    const { rerender } = show();
    await ready();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    rerender(<SWRConfig value={{}}>closed</SWRConfig>);
    await act(async () => fail());
    expect(toast.error).toHaveBeenCalledWith(expect.any(Error), "Couldn't save the goals. Try again.");
  });

  it('"Set for everyone" and Undo do nothing while a save runs', async () => {
    let land = () => {};
    putTeamWeek.mockImplementationOnce((_w, rows) => new Promise((done) => {
      land = () => done({ results: rows.map((r) => ({ userId: r.userId, ok: false, error: 'Locked' })) });
    }));
    show();
    await ready();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Copy last week' }) as HTMLButtonElement).disabled).toBe(false));
    type('Ana Torres Interviews', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Copy last week' }));
    const undo = toast.action.mock.calls[0][2] as () => void;
    type('Ana Torres Interviews', '7');
    fireEvent.click(saveBtn());
    act(() => undo());
    expect(input('Ana Torres Interviews').value).toBe('7');
    fireEvent.click(screen.getByRole('button', { name: /Bidder bids/ }));
    const item = await screen.findByRole('menuitem', { name: 'Set for everyone' });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => land());
    act(() => undo()); // the save is over
    expect(input('Ana Torres Interviews').value).toBe('9');
  });

  it('forgets the cached team week before onSaved, so the table never shows the old goals', async () => {
    let cached: unknown = 'not read';
    const cache = new Map();
    onSaved.mockImplementationOnce(() => { cached = cache.get(unstable_serialize(['team-report', WEEK]))?.data; });
    function Table() {
      useSWR(['team-report', WEEK], async () => ({ weekStart: WEEK, users: [] }));
      return null;
    }
    const ui = (table: boolean) => (
      <SWRConfig value={{ provider: () => cache }}>
        {table ? <Table /> : <GoalGrid week={WEEK} onCancel={onCancel} onSaved={onSaved} />}
      </SWRConfig>
    );
    const { rerender } = render(ui(true));
    await act(async () => {});
    rerender(ui(false));
    await ready();
    expect(cache.get(unstable_serialize(['team-report', WEEK]))?.data).toBeTruthy();
    type('Ana Torres Interviews', '9');
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(cached).toBeUndefined();
  });

  it('leaves nothing behind when it closes: not dirty, and no Undo for a form that is gone', async () => {
    toast.action.mockReturnValueOnce('undo-1');
    const dirty = vi.fn();
    const { unmount } = show(dirty);
    await ready();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Copy last week' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Copy last week' }));
    type('Ana Torres Interviews', '9');
    expect(dirty).toHaveBeenLastCalledWith(true);
    unmount();
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(toast.dismiss).toHaveBeenCalledWith('undo-1');
  });
});
