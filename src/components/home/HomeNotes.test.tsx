// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import HomeNotes from './HomeNotes';

vi.mock('../../api/endpoints', () => ({ getWeekPlan: vi.fn() }));

/** A week's read: its notes. */
const week = (weekStart: string, recapNotes = '') => ({ weekStart, recapNotes, days: [] });
const weeks = (...all: ReturnType<typeof week>[]) =>
  vi.mocked(api.getWeekPlan).mockImplementation(async (monday) => (all.find((w) => w.weekStart === monday) ?? week(monday)) as never);

beforeEach(() => { weeks(); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const show = (props: Partial<Parameters<typeof HomeNotes>[0]> = {}) => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <MemoryRouter><ul aria-label="Daily"><HomeNotes day="2026-11-18" today="2026-11-18" {...props} /></ul></MemoryRouter>
  </SWRConfig>,
);
const bullets = async (name: string) => within(await screen.findByRole('list', { name })).getAllByRole('listitem').map((l) => l.textContent);

describe('HomeNotes', () => {
  it("shows the week's notes as bullets, read-only: Plans has no notes form", async () => {
    weeks(week('2026-11-16', 'US roles first\nAsk Lee'));
    show();
    expect(await bullets('Goals this week')).toEqual(['US roles first', 'Ask Lee']);
    expect(screen.queryByRole('link', { name: /Edit/ })).toBeNull();
    expect(screen.queryByText(/Plan for/)).toBeNull(); // the old "next" row is gone
  });

  it("someone else's page: their notes, read for them", async () => {
    weeks(week('2026-11-16', 'US roles first'));
    show({ userId: 'u2', day: '2026-11-17' });
    expect(await bullets('Goals this week')).toEqual(['US roles first']);
    expect(api.getWeekPlan).toHaveBeenCalledWith('2026-11-16', 'u2', '2026-11-18');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('more than five bullets: the first five, then the rest on a click', async () => {
    weeks(week('2026-11-16', 'a\nb\nc\nd\ne\nf\ng'));
    show();
    expect(await bullets('Goals this week')).toHaveLength(5);
    const more = screen.getByRole('button', { name: 'Show 2 more goals this week' });
    fireEvent.click(more);
    expect(await bullets('Goals this week')).toHaveLength(7);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(more);
    expect(await bullets('Goals this week')).toHaveLength(5);
  });

  it('nothing written: no rows at all', async () => {
    weeks(week('2026-11-16', ' \n• '));
    show();
    await waitFor(() => expect(api.getWeekPlan).toHaveBeenCalled());
    expect(screen.getByRole('list', { name: 'Daily' }).textContent).toBe('');
  });

  it('a failed read says so, with Retry', async () => {
    vi.mocked(api.getWeekPlan).mockRejectedValueOnce(new Error('down'));
    show();
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load your goals");
    weeks(week('2026-11-16', 'US roles first'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await bullets('Goals this week')).toEqual(['US roles first']);
  });
});
