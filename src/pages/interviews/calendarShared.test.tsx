// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InterviewRoundRow } from '../../api/endpoints';
import { eventClass, eventLabel, eventStatusSuffix, isRejected, toEvents, type RoundEvent } from './calendarShared';
import CalendarAgenda from './CalendarAgenda';

afterEach(cleanup);

const row = (over: Partial<InterviewRoundRow> = {}): InterviewRoundRow => ({
  interviewId: 'iv1', roundId: 'r1', stage: 'intro', status: 'scheduled', scheduledAt: '2026-12-10T17:30:00Z', endsAt: null,
  companyName: 'Lumen Health', profileLabel: null, ownerId: 'u1', ownerName: 'Sam', hasCaller: true, callerId: 'c1', callerName: 'Aiko',
  ...over,
});
const CALLER_CHIP = 'bg-sky-100 text-sky-900 border-sky-300';
const asCaller = (e: RoundEvent): RoundEvent => ({ ...e, cls: CALLER_CHIP, detail: 'AT Aiko Tanaka' });

describe('calendar chips', () => {
  it('a canceled round looks canceled on the Caller calendar too (caller colour, struck through, said in words)', () => {
    const [e] = toEvents([row({ status: 'canceled' })], 'America/New_York').map(asCaller);
    expect(eventClass(e)).toContain(CALLER_CHIP);
    expect(eventClass(e)).toContain('line-through');
    expect(eventStatusSuffix(e)).toBe(' · Canceled');
  });

  it('a rejected round is marked by an icon and text, not a red edge that a caller hue could match', () => {
    const [rejected] = toEvents([row({ status: 'rejected' })], 'UTC');
    expect(isRejected(rejected.row)).toBe(true);
    expect(eventClass(asCaller(rejected))).not.toContain('red');
    expect(eventStatusSuffix(rejected)).toBe(' · Rejected');
    const [scheduled] = toEvents([row()], 'UTC');
    expect(eventStatusSuffix(scheduled)).toBe('');
    expect(eventClass(scheduled)).not.toContain('line-through');
  });
});

describe('eventLabel', () => {
  it('names the day, the time and the round, so a screen reader knows when it is', () => {
    const [e] = toEvents([row({ status: 'canceled' })], 'UTC');
    expect(eventLabel(e)).toBe('Thursday, Dec 10, 5:30 PM, Lumen Health · Intro · Canceled');
  });
});

describe('CalendarAgenda, the phone month', () => {
  // A month grid starts on the Monday before the 1st: Nov 30 belongs to the grid but not to December.
  const days = Array.from({ length: 35 }, (_, i) => new Date(2026, 10, 30 + i));
  const events = toEvents([
    row({ roundId: 'a', scheduledAt: '2026-11-30T15:00:00Z', companyName: 'November Co' }),
    row({ roundId: 'b', scheduledAt: '2026-12-10T17:30:00Z', status: 'canceled' }),
  ], 'UTC');

  it('lists only the days of the month that have rounds, with the status in words', () => {
    render(<CalendarAgenda days={days} events={events} onOpen={vi.fn()} onNew={vi.fn()} onlyDaysWithRounds month={11} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Thursday, Dec 10']);
    expect(screen.getByRole('button', { name: /Lumen Health · Intro · Canceled/ })).toBeTruthy();
    expect(screen.queryByText(/November Co/)).toBeNull();
  });

  it('says so when the month has no rounds, and a round opens on click', () => {
    const onOpen = vi.fn();
    const { rerender } = render(<CalendarAgenda days={days} events={[]} onOpen={onOpen} onNew={vi.fn()} onlyDaysWithRounds month={11} />);
    expect(screen.getByText('No rounds this month.')).toBeTruthy();
    rerender(<CalendarAgenda days={days} events={events} onOpen={onOpen} onNew={vi.fn()} onlyDaysWithRounds month={11} />);
    fireEvent.click(screen.getByRole('button', { name: /Lumen Health/ }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ roundId: 'b' }));
  });
});
