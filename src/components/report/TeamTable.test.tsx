// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({ getTeamReport: vi.fn() }));
vi.mock('../../api/endpoints', () => api);

import TeamTable from './TeamTable';

const row = (name: string, goalBids = 1, doneBids = 0) => ({
  userId: name, name, email: `${name}@x.com`, hasWeeklyPlan: true, lastLoggedDate: null,
  goal: { bidsSelf: goalBids, bidsBidder: 0, interviewsSelf: 2, interviewsCaller: 1 },
  done: { bidsSelf: doneBids, bidsBidder: 0, interviewsSelf: 1, interviewsCaller: 0 },
});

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
      ? Promise.resolve({ users: [row('Alice')] })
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

  it('adds a team total row', async () => {
    api.getTeamReport.mockResolvedValue({ users: [row('Alice', 5, 3), row('Bob', 10, 4)] });
    wrap(<TeamTable week="2026-12-07" onOpenUser={() => {}} />);
    const head = await screen.findByRole('rowheader', { name: 'Team' });
    expect(head.closest('tfoot')).toBeTruthy();
    const cells = within(head.closest('tr') as HTMLElement).getAllByRole('cell');
    expect(cells[0].textContent).toContain('7');
    expect(cells[0].textContent).toContain('15');
    expect(cells[1].textContent).toContain('2');
    expect(cells[1].textContent).toContain('6');
  });

  it('opens a person from the keyboard', async () => {
    const onOpenUser = vi.fn();
    api.getTeamReport.mockResolvedValue({ users: [row('Alice')] });
    const { container } = wrap(<TeamTable week="2026-12-07" onOpenUser={onOpenUser} />);
    const btn = await screen.findByRole('button', { name: 'Alice' });
    fireEvent.click(btn);
    expect(onOpenUser).toHaveBeenCalledTimes(1);
    expect(onOpenUser).toHaveBeenCalledWith('Alice');
    // The button lives in the name cell; the row itself has no click handler.
    expect(btn.closest('th')).toBeTruthy();
    fireEvent.click(container.querySelector('tbody tr') as HTMLElement);
    expect(onOpenUser).toHaveBeenCalledTimes(1);
    expect(btn.tabIndex).toBe(0);
    expect(container.querySelector('tbody tr')?.className).toContain('reveal-scope');
  });
});
