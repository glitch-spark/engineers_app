// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({ getTeamReport: vi.fn() }));
vi.mock('../../api/endpoints', () => api);

import TeamTable from './TeamTable';

type G = { bidsSelf: number; bidsBidder: number; interviewsSelf: number; interviewsCaller: number };
const row = (name: string, goal: G, done: G) => ({
  userId: name, name, email: `${name}@x.com`, hasWeeklyPlan: true, lastLoggedDate: null, goal, done,
});
const ZERO: G = { bidsSelf: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const simple = (name: string) => row(name, { ...ZERO, bidsSelf: 1 }, ZERO);

const wrap = (ui: React.ReactElement) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>,
);

function Harness() {
  const [week, setWeek] = useState('2026-12-07');
  return (
    <>
      <button onClick={() => setWeek('2026-12-14')}>next</button>
      <TeamTable week={week} onOpenUser={() => {}} />
    </>
  );
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('TeamTable', () => {
  it('a failed step to another week shows the error with Retry, not the previous week as this one', async () => {
    api.getTeamReport.mockImplementation((w: string) => (w === '2026-12-07'
      ? Promise.resolve({ users: [simple('Alice')] })
      : Promise.reject(new TypeError('Failed to fetch'))));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <Harness />
      </SWRConfig>,
    );
    expect(await screen.findByText('Alice')).toBeTruthy();
    fireEvent.click(screen.getByText('next'));
    expect(await screen.findByText("Couldn't load the team")).toBeTruthy();
    expect(screen.queryByText('Alice')).toBeNull();
  });

  const footCells = async () => {
    const head = await screen.findByRole('rowheader', { name: 'Team' });
    expect(head.closest('tfoot')).toBeTruthy();
    return within(head.closest('tr') as HTMLElement).getAllByRole('cell');
  };
  const figures = (c: HTMLElement) => (c.textContent ?? '').match(/^\d+\/\d+/)?.[0];

  it('adds a team total row', async () => {
    // Alice goal: bids 3+2=5, interviews 4+1=5; done: bids 1+1=2, interviews 2+1=3.
    // Bob goal: bids 6+4=10, interviews 3+2=5; done: bids 2+3=5, interviews 1+2=3.
    api.getTeamReport.mockResolvedValue({ users: [
      row('Alice', { bidsSelf: 3, bidsBidder: 2, interviewsSelf: 4, interviewsCaller: 1 }, { bidsSelf: 1, bidsBidder: 1, interviewsSelf: 2, interviewsCaller: 1 }),
      row('Bob', { bidsSelf: 6, bidsBidder: 4, interviewsSelf: 3, interviewsCaller: 2 }, { bidsSelf: 2, bidsBidder: 3, interviewsSelf: 1, interviewsCaller: 2 }),
    ] });
    wrap(<TeamTable week="2026-12-07" onOpenUser={() => {}} />);
    const cells = await footCells();
    expect(figures(cells[0])).toBe('7/15');
    expect(figures(cells[1])).toBe('6/10');
    expect(cells[2].textContent).toBe('');
    expect(cells[3].textContent).toBe('');
  });

  it('counts a person with no goal against the team goal', async () => {
    api.getTeamReport.mockResolvedValue({ users: [
      simple('Alice'),
      row('Bob', ZERO, { ...ZERO, bidsSelf: 2, interviewsCaller: 1 }),
    ] });
    wrap(<TeamTable week="2026-12-07" onOpenUser={() => {}} />);
    const cells = await footCells();
    expect(figures(cells[0])).toBe('2/1');
    expect(figures(cells[1])).toBe('1/0');
  });

  it('totals a team of one', async () => {
    api.getTeamReport.mockResolvedValue({ users: [simple('Alice')] });
    wrap(<TeamTable week="2026-12-07" onOpenUser={() => {}} />);
    const cells = await footCells();
    expect(figures(cells[0])).toBe('0/1');
    expect(figures(cells[1])).toBe('0/0');
  });

  it('opens a person from a real, focusable button in the name cell', async () => {
    const onOpenUser = vi.fn();
    api.getTeamReport.mockResolvedValue({ users: [simple('Alice')] });
    const { container } = wrap(<TeamTable week="2026-12-07" onOpenUser={onOpenUser} />);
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
