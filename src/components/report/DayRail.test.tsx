// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DayRail from './DayRail';

vi.mock('../../lib/standup', () => ({ useStandupClock: () => ({ today: '2026-12-22' }) }));
afterEach(cleanup);

const d = (date: string, over = {}) => ({ date, done: 0, pace: 0, interviews: 0, missed: false, ...over });
const days = [
  d('2026-12-21', { done: 45, pace: 48, interviews: 2, missed: true }),
  d('2026-12-22', { done: 12 }),
  d('2026-12-24', { pace: 50 }),
];
const show = (selected = '2026-12-22', onSelect = vi.fn()) => {
  render(<DayRail days={days} selected={selected} onSelect={onSelect} />);
  return onSelect;
};

describe('DayRail', () => {
  it('shows done / pace for a past day', () => {
    show();
    expect(screen.getByText('45 / 48')).toBeTruthy();
    expect(screen.getByText('2 interviews')).toBeTruthy();
  });
  it('shows the target for a future day', () => {
    show();
    expect(screen.getByText('target 50')).toBeTruthy();
  });
  it('shows done alone when pace is 0, and marks today', () => {
    show();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText(/today/)).toBeTruthy();
  });
  it('names the missed standup dot', () => {
    show();
    expect(screen.getAllByLabelText('Standup not posted')).toHaveLength(1);
  });
  it('selects another day but not the selected one', () => {
    const onSelect = show();
    const [mon, tue] = screen.getAllByRole('button');
    expect(tue.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(tue);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(mon);
    expect(onSelect).toHaveBeenCalledWith('2026-12-21');
  });
});
