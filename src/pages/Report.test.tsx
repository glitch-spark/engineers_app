// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import Report from './Report';

const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u', role: auth.role } }) }));
vi.mock('../lib/useFirstTeamMember', () => ({ useTeamLookup: () => ({ data: undefined }) }));
vi.mock('../components/report/SetupGrid', async () => {
  const { useState } = await import('react');
  return {
    default: function Grid({ week, onDirtyChange }: { week: string; onDirtyChange?: (d: boolean) => void }) {
      const [edited, setEdited] = useState(false);
      return (
        <div>
          <span>grid {week}{edited ? ' edited' : ''}</span>
          <button type="button" onClick={() => { setEdited(true); onDirtyChange?.(true); }}>edit</button>
        </div>
      );
    },
  };
});
vi.mock('../components/report/DayPanel', () => ({ default: ({ date }: { date: string }) => <div>panel {date}</div> }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()),
  getWeekPlan: vi.fn(() => new Promise(() => {})),
  getDayPlans: vi.fn(() => new Promise(() => {})),
  getTeamReport: vi.fn(() => new Promise(() => {})),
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
  it('an admin sees "Plan the week" on the team table and view=setup renders the grid; staff with view=setup get their own board', () => {
    auth.role = 'admin';
    open('/plans?week=2026-11-23');
    const link = screen.getByRole('link', { name: 'Plan the week' });
    expect(link.getAttribute('href')).toBe('/plans?week=2026-11-23&view=setup');
    cleanup();

    open('/plans?week=2026-11-23&view=setup');
    expect(screen.getByText('grid 2026-11-23')).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Team' }).getAttribute('href')).toBe('/plans?week=2026-11-23');
    expect(screen.queryByRole('link', { name: 'Plan the week' })).toBeNull();
    cleanup();

    auth.role = 'staff';
    open('/plans?week=2026-11-23&view=setup');
    expect(screen.queryByText(/^grid/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Plan the week' })).toBeNull();
    expect(screen.getByRole('link', { name: 'My plan' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('Report setup grid with unpublished edits', () => {
  const question = () => screen.queryByRole('dialog', { name: 'Leave without publishing?' });
  const answer = async (choice: 'Cancel' | 'Leave') => {
    const dialog = await screen.findByRole('dialog', { name: 'Leave without publishing?' });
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
    fireEvent.click(screen.getByRole('link', { name: '← Team' }));
    await answer('Cancel');
    expect(screen.getByText('grid 2026-11-09 edited')).toBeTruthy();
    expect(native).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await answer('Leave');
    expect(await screen.findByText('grid 2026-11-16')).toBeTruthy();
  });
});
