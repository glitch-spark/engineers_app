// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import WeekStandup from './WeekStandup';

vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), putWeekStandup: vi.fn() }));

const put = vi.mocked(api.putWeekStandup);
const WEEK = '2026-12-21';
const FRIDAY = '2026-12-25';
const SATURDAY = '2026-12-26';
const SUNDAY = '2026-12-27';
const NUMBERS = {
  bids: { weekday: 470, weekdayGoal: 500, saturday: 100, saturdayGoal: 100, bidder: 300, bidderGoal: 500 },
  interviews: { done: 4, goal: 6, passed: 1, rejected: 1, waiting: 2 },
};
const GOALS = 'Finish the Globex take-home\nPrep system design\nApply to 10 React roles';
const POSTED: api.WeekStandup = {
  goals: [
    { text: 'Finish the Globex take-home', mark: 'done', why: '' },
    { text: 'Prep system design', mark: 'partly', why: 'Did caching, not sharding' },
    { text: 'Apply to 10 React roles', mark: 'not', why: 'Only 4 open roles' },
  ],
  extra: 'Busy week', submittedAt: '2026-12-26T23:40:00Z', late: false,
};
const plan = (over: Partial<api.WeekPlan> = {}) => ({
  weekStart: WEEK, recapNotes: GOALS, standup: null, standupNumbers: NUMBERS, ...over,
}) as api.WeekPlan;
const show = (over: Partial<api.WeekPlan> = {}, today = SATURDAY, readOnly = false) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <WeekStandup week={plan(over)} weekKey={['week-plan', WEEK, 'me']} today={today} readOnly={readOnly} />
    </SWRConfig>,
  );
const group = (name: string) => screen.getByRole('group', { name });
const mark = (goal: string, label: string) => fireEvent.click(within(group(goal)).getByLabelText(label));
const postButton = () => screen.getByRole('button', { name: /Post week standup|Posting|Save changes|Saving/ });

beforeEach(() => { put.mockReset().mockImplementation(async () => plan({ standup: POSTED }) as never); });
afterEach(cleanup);

describe('WeekStandup', () => {
  it('Mon to Fri: only says it opens Saturday', () => {
    show({}, FRIDAY);
    expect(screen.getByText('Opens Saturday')).toBeTruthy();
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Saturday: a radio group per goal, post disabled until every goal is marked', () => {
    show();
    expect(screen.getByText('Due Sat 6 PM')).toBeTruthy();
    expect(screen.getByText('Mark 3 more goals to post')).toBeTruthy();
    expect((postButton() as HTMLButtonElement).disabled).toBe(true);
    mark('Finish the Globex take-home', 'Done');
    mark('Prep system design', 'Partly');
    expect(screen.getByText('Mark 1 more goal to post')).toBeTruthy();
    mark('Apply to 10 React roles', 'Not done');
    expect(screen.queryByText(/more goal/)).toBeNull();
    expect((postButton() as HTMLButtonElement).disabled).toBe(false);
    expect(within(group('Prep system design')).getAllByRole('radio')).toHaveLength(3);
  });

  it('shows the numbers as metrics', () => {
    show();
    expect(screen.getByText('30 short')).toBeTruthy();
    expect(screen.getByText('2 short')).toBeTruthy();
    expect(screen.getByText('Saturday 100 / 100 · Bidder 300 / 500')).toBeTruthy();
    expect(screen.getByText('1 passed · 1 rejected · 2 waiting')).toBeTruthy();
  });

  it('after Saturday and not posted it is late', () => {
    show({}, SUNDAY);
    expect(screen.getByText('Late')).toBeTruthy();
  });

  it('posts the marks keyed by goal text, reasons only for partly and not, and the extra text', async () => {
    show();
    mark('Finish the Globex take-home', 'Done');
    mark('Prep system design', 'Partly');
    mark('Apply to 10 React roles', 'Not done');
    fireEvent.change(screen.getAllByLabelText(/What happened/)[0], { target: { value: 'x' } });
    fireEvent.change(screen.getAllByLabelText(/What happened/)[1], { target: { value: 'Only 4 open roles' } });
    fireEvent.change(screen.getByLabelText(/Anything else about the week/), { target: { value: 'Busy week' } });
    fireEvent.click(postButton());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith(WEEK, {
      goals: [
        { text: 'Finish the Globex take-home', mark: 'done' },
        { text: 'Prep system design', mark: 'partly', why: 'x' },
        { text: 'Apply to 10 React roles', mark: 'not', why: 'Only 4 open roles' },
      ],
      extra: 'Busy week',
    });
  });

  it('with no goals posting is allowed', async () => {
    show({ recapNotes: '' });
    expect(screen.getByText('You set no personal goals this week.')).toBeTruthy();
    fireEvent.click(postButton());
    await waitFor(() => expect(put).toHaveBeenCalledWith(WEEK, { goals: [], extra: '' }));
  });

  it('is busy while posting and shows a failure inline', async () => {
    put.mockRejectedValueOnce(new Error('The week standup opens on Saturday.'));
    show({ recapNotes: '' });
    fireEvent.click(postButton());
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/opens on Saturday/)).toBeTruthy();
    expect((postButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('a goal line written twice is one goal', async () => {
    show({ recapNotes: 'Ship it\nShip it\nRest' });
    expect(screen.getByText('Mark 2 more goals to post')).toBeTruthy();
    mark('Ship it', 'Done');
    mark('Rest', 'Not done');
    fireEvent.click(postButton());
    await waitFor(() => expect(put).toHaveBeenCalledWith(WEEK, { goals: [{ text: 'Ship it', mark: 'done' }, { text: 'Rest', mark: 'not' }], extra: '' }));
  });

  it('a 422 reloads the week so stale goal lines refresh', async () => {
    const fetcher = vi.fn(async () => 'week');
    const key = ['week-plan', WEEK, 'me'];
    function Reader() { useSWR(key, fetcher); return null; }
    put.mockRejectedValueOnce(new ApiError(422, null, 'Unknown goal: mark this week\'s goals'));
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <Reader />
        <WeekStandup week={plan({ recapNotes: '' })} weekKey={key} today={SATURDAY} />
      </SWRConfig>,
    );
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    fireEvent.click(postButton());
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });

  it('posted view tells the owner when the goals changed since posting, not a viewer', () => {
    show({ standup: POSTED });
    expect(screen.queryByText(/Goals changed since posting/)).toBeNull();
    cleanup();
    show({ standup: POSTED, recapNotes: `${GOALS}\nNew goal` });
    expect(screen.getByText('Goals changed since posting. Edit to mark them.')).toBeTruthy();
    cleanup();
    show({ standup: POSTED, recapNotes: `${GOALS}\nNew goal` }, SATURDAY, true);
    expect(screen.queryByText(/Goals changed since posting/)).toBeNull();
  });

  it('posted view: badge, score cards, goals with icons, reasons, Edit', () => {
    show({ standup: POSTED });
    expect(screen.getByText(/^Posted Sat 5:40 PM$/)).toBeTruthy();
    expect(screen.queryByText('Late')).toBeNull();
    expect(screen.getByRole('img', { name: 'Done' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Partly done' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Not done' })).toBeTruthy();
    expect(screen.getByText('Did caching, not sharding')).toBeTruthy();
    expect(screen.getByText('Finish the Globex take-home').className).toMatch(/line-through/);
    expect(screen.getByText('Busy week')).toBeTruthy();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('a late post shows a Late badge', () => {
    show({ standup: { ...POSTED, late: true } });
    expect(screen.getByText('Late')).toBeTruthy();
  });

  it('Edit prefills from the post and saves the changes; Cancel goes back', async () => {
    show({ standup: POSTED });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect((within(group('Prep system design')).getByLabelText('Partly') as HTMLInputElement).checked).toBe(true);
    expect((screen.getAllByLabelText(/What happened/)[0] as HTMLInputElement).value).toBe('Did caching, not sharding');
    expect((screen.getByLabelText(/Anything else/) as HTMLTextAreaElement).value).toBe('Busy week');
    mark('Prep system design', 'Done');
    fireEvent.click(postButton());
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1].goals[1]).toEqual({ text: 'Prep system design', mark: 'done' });
  });

  it('the goals card reads "N of M done", and "All done ✓" when every goal is', () => {
    show({ standup: POSTED });
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    cleanup();
    show({ standup: { ...POSTED, goals: POSTED.goals.map((g) => ({ ...g, mark: 'done' as const })) } });
    expect(screen.getByText('All done ✓')).toBeTruthy();
  });

  it('after a post focus moves to Edit', async () => {
    const { rerender } = show({ recapNotes: '' });
    fireEvent.click(postButton());
    await waitFor(() => expect(put).toHaveBeenCalled());
    // The week read is replaced by the answer (what the page's SWR cache does).
    rerender(
      <SWRConfig value={{ provider: () => new Map() }}>
        <WeekStandup week={plan({ recapNotes: '', standup: { ...POSTED, goals: [] } })} weekKey={['week-plan', WEEK, 'me']} today={SATURDAY} />
      </SWRConfig>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' })));
  });

  it('keeps the Late badge while editing a late post', () => {
    show({ standup: { ...POSTED, late: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Late')).toBeTruthy();
  });

  it('Cancel leaves edit mode', () => {
    show({ standup: POSTED });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('a goal edited since the post needs a mark again', () => {
    show({ standup: POSTED, recapNotes: `${GOALS}\nNew goal` });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Mark 1 more goal to post')).toBeTruthy();
  });

  it('someone else: their post read-only, or Not posted yet from Saturday', () => {
    show({ standup: POSTED }, SATURDAY, true);
    expect(screen.getByText('Prep system design')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show({}, SATURDAY, true);
    expect(screen.getByText('Not posted yet')).toBeTruthy();
    expect(screen.queryByRole('group')).toBeNull();
    cleanup();
    const { container } = show({}, FRIDAY, true);
    expect(container.textContent).toBe('');
  });
});
