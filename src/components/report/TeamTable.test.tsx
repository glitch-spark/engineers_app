// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({ getTeamReport: vi.fn() }));
vi.mock('../../api/endpoints', () => api);

import TeamTable from './TeamTable';

const row = (name: string) => ({
  userId: name, name, email: `${name}@x.com`, hasWeeklyPlan: true, lastLoggedDate: null,
  goal: { bidsSelf: 1, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 },
  done: { bidsSelf: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 },
});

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
});
