// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import * as api from '../api/endpoints';
import Report from './Report';

const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u', role: auth.role } }) }));
vi.mock('../lib/useFirstTeamMember', () => ({ useTeamLookup: () => ({ data: undefined }) }));
vi.mock('../components/report/GoalGrid', async () => {
  const { useState } = await import('react');
  return {
    default: function Grid({ week, onDirtyChange, onCancel }: { week: string; onDirtyChange?: (d: boolean) => void; onCancel: () => void }) {
      const [edited, setEdited] = useState(false);
      return (
        <div>
          <span>grid {week}{edited ? ' edited' : ''}</span>
          <button type="button" onClick={() => { setEdited(true); onDirtyChange?.(true); }}>edit</button>
          <button type="button" onClick={onCancel}>Cancel goals</button>
        </div>
      );
    },
  };
});
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, error: toast.error } };
});
vi.mock('../components/report/DayPanel', () => ({ default: ({ date }: { date: string }) => <div>panel {date}</div> }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()),
  getWeekPlan: vi.fn(() => new Promise(() => {})),
  getTeamReport: vi.fn(() => new Promise(() => {})),
  putWeekPlan: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  auth.role = 'staff';
});

const open = (url: string) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter initialEntries={[url]}><Report /></MemoryRouter>
    </SWRConfig>,
  );

describe('Report ?day=', () => {
  it('opens that day', () => {
    open('/plans?day=2026-11-17');
    expect(screen.getByText('panel 2026-11-17')).toBeTruthy();
  });
  it('ignores a malformed day', () => {
    open('/plans?day=nope');
    expect(screen.queryByText(/^panel/)).toBeNull();
  });
});

describe('Report view=setup', () => {
  it('an admin opens the grid from the team table and Cancel goes back; view=setup renders the grid; staff with view=setup get their own board', async () => {
    auth.role = 'admin';
    open('/plans?week=2026-11-23');
    fireEvent.click(screen.getByRole('button', { name: 'Set weekly goals' }));
    expect(screen.getByText('grid 2026-11-23')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel goals' }));
    expect(await screen.findByRole('button', { name: 'Set weekly goals' })).toBeTruthy();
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
    expect(screen.getByRole('link', { name: 'My plan' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('Report setup grid with unsaved edits', () => {
  const question = () => screen.queryByRole('dialog', { name: 'Leave without saving?' });
  const answer = async (choice: 'Cancel' | 'Leave') => {
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    expect(dialog.textContent).toContain('Your changes to this week will be lost.');
    fireEvent.click(within(dialog).getByRole('button', { name: choice }));
    await waitFor(() => expect(question()).toBeNull());
  };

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
    await answer('Leave');
    expect(await screen.findByText('grid 2026-11-16')).toBeTruthy();
  });
});

describe('Report person page', () => {
  const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
  const plan = {
    weekStart: '2026-12-14', exists: true, draft: false, userId: 'u', goal: { ...counts, bidsSelf: 1200 }, done: counts,
    routines: [{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }], weeklyGoals: [], progress: {},
    recapNotes: '', stages: { self: {}, caller: {} }, days: [], plansOwnWeek: true, dayBids: {}, satGoal: { bidsSelf: 200, bidsBidder: null },
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 15, 12)); // Tuesday of the week under test
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(api.getWeekPlan).mockImplementation(() => new Promise(() => {}));
  });

  it('shows the goal, the week table and the to-dos for a person, in that order', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14');
    const goal = await screen.findByRole('heading', { name: 'Weekly goals' });
    const table = screen.getByRole('table', { name: 'Week plan and progress' });
    const todos = screen.getByRole('heading', { name: 'To-dos' });
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(goal, table)).toBe(true);
    expect(before(table, todos)).toBe(true);
  });

  const typeTuesday = async (value = '150') => {
    const input = (await screen.findByLabelText('Bids planned for Tue, Dec 15')) as HTMLInputElement;
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    return input;
  };

  it('saves a changed day target through the week plan endpoint, sending the whole day map', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue({ ...plan, dayBids: { '2026-12-14': 100 } } as never);
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    open('/plans?week=2026-12-14');
    await typeTuesday();
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const [week, body] = vi.mocked(api.putWeekPlan).mock.calls[0];
    expect(week).toBe('2026-12-14');
    expect(body).toMatchObject({ recapNotes: '', routines: plan.routines, goal: plan.goal });
    expect(body.dayBids).toEqual({ '2026-12-14': 100, '2026-12-15': 150 }); // replaces, so both keys; no padded zeros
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
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Split evenly' })).toBeNull();
    expect(screen.queryByRole('button', { name: /write update|edit update/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mon, Dec 14/ }));
    expect(screen.getByText('panel 2026-12-14')).toBeTruthy();
  });

  it('shows the error state with Retry when the week fails to load', async () => {
    vi.mocked(api.getWeekPlan).mockRejectedValue(new Error('boom'));
    open('/plans?week=2026-12-14');
    expect(await screen.findByText("Couldn't load this week")).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});
