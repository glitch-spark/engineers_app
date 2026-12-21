// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import HomeNotes from './HomeNotes';

vi.mock('../../api/endpoints', () => ({ getWeekPlan: vi.fn(), getDayPlan: vi.fn() }));

/** A week's read: its notes and the days with a posted standup. */
const week = (weekStart: string, recapNotes = '', posted: string[] = []) =>
  ({ weekStart, recapNotes, days: ['16', '17', '18', '19'].map((d) => `2026-11-${d}`).concat(posted).filter((d, i, a) => a.indexOf(d) === i).sort()
    .map((date) => ({ date, submitted: posted.includes(date) })) });
const weeks = (...all: ReturnType<typeof week>[]) =>
  vi.mocked(api.getWeekPlan).mockImplementation(async (monday) => (all.find((w) => w.weekStart === monday) ?? week(monday)) as never);
const standup = (next: string) => vi.mocked(api.getDayPlan).mockImplementation(async (date) => ({ date, next }) as never);

beforeEach(() => { weeks(); standup(''); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const show = (props: Partial<Parameters<typeof HomeNotes>[0]> = {}) => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <MemoryRouter><ul aria-label="Daily"><HomeNotes day="2026-11-18" today="2026-11-18" {...props} /></ul></MemoryRouter>
  </SWRConfig>,
);
const bullets = async (name: string) => within(await screen.findByRole('list', { name })).getAllByRole('listitem').map((l) => l.textContent);

describe('HomeNotes', () => {
  it("shows the week's notes as bullets, with a link to edit them on Plans", async () => {
    weeks(week('2026-11-16', 'US roles first\nAsk Lee'));
    show();
    expect(await bullets('Week notes')).toEqual(['US roles first', 'Ask Lee']);
    expect(screen.getByRole('link', { name: 'Edit week notes' }).getAttribute('href')).toBe('/plans');
    expect(screen.queryByText('Plan for today')).toBeNull(); // no standup posted yet
    expect(api.getDayPlan).not.toHaveBeenCalled();
  });

  it("the plan for today is the last posted standup's next working day, never today's own", async () => {
    weeks(week('2026-11-16', '', ['2026-11-16', '2026-11-17', '2026-11-18']));
    standup('Prepare for Globex\n40 US bids');
    show();
    expect(await bullets('Plan for today')).toEqual(['Prepare for Globex', '40 US bids']);
    expect(screen.getByText('From your standup on Tue, Nov 17')).toBeTruthy();
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-11-17', undefined);
    expect(screen.queryByText('Week notes')).toBeNull();
  });

  it('on a Monday it comes from last week', async () => {
    weeks(week('2026-11-16'), week('2026-11-09', 'Old notes', ['2026-11-13', '2026-11-14']));
    standup('Start with EU');
    show({ day: '2026-11-16', today: '2026-11-16' });
    expect(await bullets('Plan for today')).toEqual(['Start with EU']);
    expect(screen.getByText('From your standup on Sat, Nov 14')).toBeTruthy();
    expect(screen.queryByText('Old notes')).toBeNull(); // last week's notes stay in last week
  });

  it('a Sunday has no plan row: that standup was about Monday', async () => {
    weeks(week('2026-11-16', 'US roles first', ['2026-11-21']));
    standup('For Monday');
    show({ day: '2026-11-22', today: '2026-11-22' });
    await screen.findByText('Week notes');
    expect(api.getDayPlan).not.toHaveBeenCalled();
  });

  it("someone else's page on a past day: read for them, their words, no Edit", async () => {
    weeks(week('2026-11-16', 'US roles first', ['2026-11-16']));
    standup('Send bids');
    show({ userId: 'u2', day: '2026-11-17' });
    expect(await bullets('Plan for the day')).toEqual(['Send bids']);
    expect(screen.getByText('From their standup on Mon, Nov 16')).toBeTruthy();
    expect(api.getWeekPlan).toHaveBeenCalledWith('2026-11-16', 'u2', '2026-11-18');
    expect(api.getDayPlan).toHaveBeenCalledWith('2026-11-16', 'u2');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('more than five bullets: the first five, then the rest on a click', async () => {
    weeks(week('2026-11-16', 'a\nb\nc\nd\ne\nf\ng'));
    show();
    expect(await bullets('Week notes')).toHaveLength(5);
    const more = screen.getByRole('button', { name: 'Show 2 more week notes' });
    fireEvent.click(more);
    expect(await bullets('Week notes')).toHaveLength(7);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(more);
    expect(await bullets('Week notes')).toHaveLength(5);
  });

  it('nothing written: no rows at all', async () => {
    weeks(week('2026-11-16', ' \n• ', ['2026-11-17']));
    show();
    await waitFor(() => expect(api.getDayPlan).toHaveBeenCalled());
    expect(screen.getByRole('list', { name: 'Daily' }).textContent).toBe('');
  });

  it('a failed read says so, with Retry', async () => {
    vi.mocked(api.getWeekPlan).mockRejectedValueOnce(new Error('down'));
    show();
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load your notes");
    weeks(week('2026-11-16', 'US roles first'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await bullets('Week notes')).toEqual(['US roles first']);
  });
});
