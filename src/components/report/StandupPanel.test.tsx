// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import type { DayPlan, StandupInput, TodayInterview } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { friendlyMessage } from '../../lib/notify';
import StandupPanel from './StandupPanel';

const api = vi.hoisted(() => ({ getDayPlan: vi.fn(), putDayPlan: vi.fn(), deleteDayPlan: vi.fn(), updateInterviewStage: vi.fn() }));
vi.mock('../../api/endpoints', () => api);
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<typeof import('../../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

const [TUE, WED, THU, SUN] = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-20'];
const WED_2PM = new Date('2026-12-23T20:00:00Z');
const WED_610PM = new Date('2026-12-24T00:10:00Z'); // already Thursday in most of the world
const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const plan = (over: Partial<DayPlan> = {}): DayPlan => ({
  date: WED, exists: true, userId: 'u', targets: { ...counts, bidsSelf: 1200 }, items: [], progress: {}, focus: [],
  done: { ...counts, bidsSelf: 175, bidsBidder: 38, interviewsSelf: 1, interviewsCaller: 2 }, bidsBidderAuto: 40,
  bidsTotals: { self: 175, selfTarget: 1200, bidder: 40, bidderTarget: null, total: 215, target: 1200 },
  interviews: { self: 1, caller: 2, stages: { self: {}, caller: {} } },
  notes: '', blockers: '', next: '', submittedAt: null, late: false, loggedAt: null, submitted: false, weekSaved: true, ...over,
});
const round = (o: Partial<TodayInterview> = {}): TodayInterview => ({
  interviewId: 'iv-a', roundId: 'r-a', companyName: 'Acme', profileName: 'Backend', stage: 'tech1', status: 'scheduled', state: 'unmarked',
  scheduledAt: '2026-12-23T20:00:00Z', endsAt: '2026-12-23T21:00:00Z', rescheduledTo: null,
  who: { kind: 'self', name: null, assigned: true, confirmed: false }, steps: [{ stage: 'tech1', state: 'today' }], ...o,
});
const BLOCK1 = 'Answer 1 interview on the Plans page before posting your standup.';
const ANSWERS = ['Completed', 'Passed', 'Rejected', 'Rescheduled', 'Canceled'];
const posted = (over: Partial<DayPlan> = {}) => plan({
  notes: 'Bids on US roles\nOne intro call', blockers: 'Login fails', next: 'Follow up', submitted: true, submittedAt: '2026-12-24T00:05:00', ...over,
});

let stored: Record<string, DayPlan>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(WED_610PM);
  stored = {};
  api.getDayPlan.mockImplementation(async (d: string) => stored[d] ?? plan({ date: d }));
  api.putDayPlan.mockImplementation(async (d: string, body: StandupInput) => (stored[d] = posted({ date: d, ...body })));
  api.deleteDayPlan.mockImplementation(async (d: string) => { delete stored[d]; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

type Props = React.ComponentProps<typeof StandupPanel>;
let refresh: () => Promise<unknown>;
function Refresh() {
  const { mutate } = useSWRConfig();
  refresh = () => mutate(() => true);
  return null;
}
const setup = (props: Partial<Props> = {}) => {
  const onSaved = vi.fn();
  const onDirtyChange = vi.fn();
  const cache = new Map();
  const ui = (p: Partial<Props>) => (
    <MemoryRouter>
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
        <Refresh />
        <StandupPanel date={WED} readOnly={false} onSaved={onSaved} onDirtyChange={onDirtyChange} {...props} {...p} />
      </SWRConfig>
    </MemoryRouter>
  );
  const { rerender, unmount } = render(ui({}));
  return { onSaved, onDirtyChange, unmount, show: (p: Partial<Props>) => rerender(ui(p)) };
};
const did = () => screen.findByLabelText(/^What did you do today/) as Promise<HTMLTextAreaElement>;
const box = (name: RegExp) => screen.getByLabelText(name) as HTMLTextAreaElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
/** The one-line facts: "18 of 50 bids [pill] · Bidder 40 · 3 interviews". */
const loaded = () => screen.findByText((_, el) => el?.tagName === 'P' && /Bidder .* interview/.test(el.textContent ?? ''));
/** Opens the blockers box behind "+ Add a blocker". */
const blockers = async () => { await click('+ Add a blocker'); return box(/^Any blockers/); };

describe('StandupPanel states', () => {
  it('shows bids done against the pace, bidder bids and interviews', async () => {
    stored[WED] = plan({ pace: 50, done: { ...counts, bidsSelf: 18, interviewsSelf: 1, interviewsCaller: 2 } });
    setup();
    const facts = await loaded();
    expect(facts.textContent).toBe('18 of 50 bids32 to go·Bidder 40 ·3 interviews');
    expect(api.getDayPlan).toHaveBeenCalledWith(WED, undefined);
  });

  it('says the target is met, and says nothing about pace without a goal', async () => {
    stored[TUE] = plan({ date: TUE, pace: 50, done: { ...counts, bidsSelf: 50 } });
    const { show } = setup({ date: TUE });
    expect(await screen.findByText('Done ✓')).toBeTruthy();
    stored[TUE] = plan({ date: TUE, pace: 50, done: { ...counts, bidsSelf: 20 } });
    await act(async () => { await refresh(); });
    expect(await screen.findByText('30 short')).toBeTruthy(); // a past day falls short, it has nothing left "to go"
    stored[WED] = plan({ pace: 0 });
    show({ date: WED });
    expect(await screen.findByText('175')).toBeTruthy();
    expect(screen.queryByText(/to go|Done/)).toBeNull();
  });

  it('has no "What is next?" box, and keeps blockers behind "+ Add a blocker"', async () => {
    setup();
    await did();
    expect(screen.queryByLabelText(/What is next/)).toBeNull();
    expect(screen.queryByLabelText(/^Any blockers/)).toBeNull();
    const b = await blockers();
    expect(document.activeElement).toBe(b);
  });

  it('shows a stored blocker without the link', async () => {
    stored[WED] = posted();
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    expect(box(/^Any blockers/).value).toBe('• Login fails');
    expect(screen.queryByRole('button', { name: '+ Add a blocker' })).toBeNull();
  });

  it('is closed before 6 PM today, and opens at 6 PM without a reload', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-23T23:59:30Z'));
    setup();
    expect(await screen.findByText('The standup opens at 6 PM Chicago time.')).toBeTruthy();
    expect(screen.getByText('Due 6 PM')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(await did()).toBeTruthy();
    expect(screen.getByText('Due now')).toBeTruthy();
  });

  it('keeps typed text when midnight passes', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-24T05:59:30Z'));
    setup();
    type(await did(), '• still writing');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText('Missed')).toBeTruthy();
    expect((await did()).value).toBe('• still writing');
    await click('Post standup');
    expect(api.putDayPlan.mock.calls[0][0]).toBe(WED);
  });

  it('a missed day has the form', async () => {
    setup({ date: TUE });
    expect(await did()).toBeTruthy();
    expect(screen.getByText('Missed')).toBeTruthy();
  });

  it('a future day has its pace target and no form', async () => {
    stored[THU] = plan({ date: THU, pace: 240 });
    const { show } = setup({ date: THU });
    const facts = await loaded();
    expect(facts.textContent).toBe('Target 240 bids·Bidder — ·3 interviews');
    expect(screen.getByText('You write this standup at the end of the day.')).toBeTruthy();
    expect(screen.getByText('Upcoming')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByText(/planned/)).toBeNull();
    stored[THU] = plan({ date: THU, pace: 0 });
    await act(async () => { await refresh(); });
    show({ date: THU });
    expect(await screen.findByText('You write this standup at the end of the day.')).toBeTruthy();
    expect((await loaded()).textContent).toContain('No target');
  });

  it('a Sunday shows its numbers with no status and no form', async () => {
    setup({ date: SUN });
    await loaded();
    expect(screen.queryByText(/Missed|Due|Upcoming/)).toBeNull();
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByText('No standup is needed on a Sunday.')).toBeTruthy();
  });

  it('a Sunday standup that was posted shows as posted', async () => {
    stored[SUN] = posted({ date: SUN });
    setup({ date: SUN });
    expect(await screen.findByText('Posted')).toBeTruthy();
    expect(screen.getByText('Login fails')).toBeTruthy();
  });

  it('a posted day shows its answers as lists, with Edit and Delete', async () => {
    stored[WED] = posted({ next: '' });
    setup();
    expect((await screen.findAllByRole('listitem')).map((l) => l.textContent)).toEqual(['Bids on US roles', 'One intro call', 'Login fails']);
    expect(screen.queryByText('Next working day')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit standup' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete standup' })).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it.each([[TUE, 'No standup was posted.'], [WED, 'No standup posted yet.'], [THU, 'The standup comes in at the end of the day.']])('readOnly never shows a form (%s)', async (date, text) => {
    setup({ date, readOnly: true, userId: 'u2' });
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    expect(api.getDayPlan).toHaveBeenCalledWith(date, 'u2');
  });

  it('readOnly shows a posted day without Edit and Delete', async () => {
    stored[WED] = posted();
    setup({ readOnly: true, userId: 'u2' });
    expect(await screen.findByText('Login fails')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows loading, then an error with Retry that loads the day', async () => {
    api.getDayPlan.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    setup();
    expect(screen.getByRole('status').textContent).toBe('Loading the standup…');
    expect(await screen.findByText("Couldn't load this standup")).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    await click('Retry');
    expect(await did()).toBeTruthy();
  });

  it('a failed refresh says so, with Retry, above the standup it keeps', async () => {
    stored[WED] = posted();
    setup();
    const kept = await screen.findByText('Login fails');
    api.getDayPlan.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(async () => { await refresh().catch(() => {}); });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain("Couldn't refresh this standup.");
    expect(alert.compareDocumentPosition(kept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click('Retry');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Login fails')).toBeTruthy();
  });
});

describe('StandupPanel posting', () => {
  it('posts the clean answers and nothing else, once, then shows them', async () => {
    const { onSaved, onDirtyChange } = setup();
    let end = () => {};
    api.putDayPlan.mockImplementationOnce((d: string, body: StandupInput) => new Promise((ok) => {
      end = () => ok(stored[d] = posted({ date: d, ...body }));
    }));
    type(await did(), '• one\n• two\n• ');
    type(await blockers(), '• more');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    const form = screen.getByRole('form');
    fireEvent.submit(form);
    fireEvent.submit(form);
    await act(async () => end());
    expect(api.putDayPlan.mock.calls).toEqual([[WED, { notes: 'one\ntwo', blockers: 'more' }]]);
    expect(toast.success).toHaveBeenCalledWith('Standup posted');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['one', 'two', 'more']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit standup' }));
  });

  it('needs the first answer: a focused empty box is still empty', async () => {
    setup();
    const first = await did();
    fireEvent.focus(first);
    expect(first.value).toBe('• ');
    type(await blockers(), 'stuck');
    await click('Post standup');
    expect(screen.getByText('Write what you did today.')).toBeTruthy();
    expect(document.activeElement).toBe(first);
    expect(api.putDayPlan).not.toHaveBeenCalled();
    type(first, 'done');
    expect(screen.queryByText('Write what you did today.')).toBeNull();
  });

  it('refuses an answer over 2,000 characters, at that answer, and keeps the text', async () => {
    setup();
    type(await did(), 'ok');
    const next = await blockers();
    type(next, 'x'.repeat(2001));
    await click('Post standup');
    expect(api.putDayPlan).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(next);
    expect(next.value).toContain('x'.repeat(2001));
    expect(screen.getByText('Too long. Keep it to 2,000 characters.')).toBeTruthy();
    type(next, 'x'.repeat(2000));
    await click('Post standup');
    expect(api.putDayPlan).toHaveBeenCalledTimes(1);
  });

  it('keeps the text after a failed post', async () => {
    const { onSaved } = setup();
    api.putDayPlan.mockRejectedValueOnce(new Error('boom'));
    type(await did(), 'one');
    await click('Post standup');
    expect(toast.error).toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect((await did()).value).toContain('one');
  });

  it('keeps what is typed during the post, as an edit of the posted standup', async () => {
    const { onDirtyChange } = setup();
    let end = () => {};
    api.putDayPlan.mockImplementationOnce((d: string, body: StandupInput) => new Promise((ok) => {
      end = () => ok(stored[d] = posted({ date: d, ...body }));
    }));
    type(await did(), 'one');
    fireEvent.submit(screen.getByRole('form'));
    type(await did(), 'one\ntwo');
    await act(async () => end());
    expect((await did()).value).toContain('two');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('a refresh keeps typed text and fills in the rest', async () => {
    setup();
    type(await did(), 'mine');
    stored[WED] = posted(); // posted from Slack meanwhile
    await act(async () => { await refresh(); });
    expect((await did()).value).toContain('mine');
    expect(box(/^Any blockers/).value).toBe('• Login fails');
  });

  it('refreshes every cached view of the day, week and team after a post and after a delete', async () => {
    const seen: string[] = [];
    const cache = new Map();
    const keys = [['week-plan', 'w', 'me'], ['team-day', WED], ['team-report', 'w'], ['home-day', WED], ['home-week', WED]];
    function View({ k }: { k: string[] }) {
      useSWR(k, () => { seen.push(k[0]); return 1; });
      return null;
    }
    render(
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
        {keys.map((k) => <View key={k[0]} k={k} />)}
        <StandupPanel date={WED} readOnly={false} />
      </SWRConfig>,
    );
    type(await did(), 'one');
    seen.length = 0;
    await click('Post standup');
    const all = keys.map((k) => k[0]).toSorted();
    await waitFor(() => expect(seen.toSorted()).toEqual(all));
    seen.length = 0;
    await click('Delete standup');
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete standup' })); });
    await waitFor(() => expect(seen.toSorted()).toEqual(all));
  });
});

describe('StandupPanel editing and deleting', () => {
  it('Edit opens the stored answers, Cancel goes back, and a cleared answer is sent as ""', async () => {
    stored[WED] = posted();
    const { onDirtyChange } = setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    const first = await did();
    expect(document.activeElement).toBe(first);
    expect(first.value).toBe('• Bids on US roles\n• One intro call');
    type(first, 'changed');
    await click('Cancel');
    expect(screen.getByText('One intro call')).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit standup' }));
    await click('Edit standup');
    type(box(/^Any blockers/), '');
    await click('Save changes');
    expect(api.putDayPlan.mock.calls).toEqual([[WED, { notes: 'Bids on US roles\nOne intro call', blockers: '' }]]);
    expect(toast.success).toHaveBeenCalledWith('Standup updated');
  });

  it('a standup posted today before 6 PM can be edited', async () => {
    vi.setSystemTime(WED_2PM);
    stored[WED] = posted();
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    expect((await did()).value).toContain('One intro call');
  });

  it('a standup deleted elsewhere before 6 PM keeps the typed text, and Cancel leaves it', async () => {
    vi.setSystemTime(WED_2PM);
    stored[WED] = posted();
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    type(await did(), 'mine');
    delete stored[WED];
    await act(async () => { await refresh(); });
    expect((await did()).value).toContain('mine');
    await click('Cancel');
    expect(screen.getByText('The standup opens at 6 PM Chicago time.')).toBeTruthy();
  });

  it('an untouched edit form closes when the standup is deleted elsewhere before 6 PM: there is nothing to post yet', async () => {
    vi.setSystemTime(WED_2PM);
    stored[WED] = posted();
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    delete stored[WED];
    await act(async () => { await refresh(); });
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByText('The standup opens at 6 PM Chicago time.')).toBeTruthy();
  });

  it('typing the stored answer back keeps the edit form open', async () => {
    stored[WED] = posted({ notes: 'one' });
    const { onDirtyChange } = setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    type(await did(), 'two');
    type(await did(), 'one');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('form')).toBeTruthy();
  });

  it('saving with nothing changed just closes the form', async () => {
    stored[WED] = posted();
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    await click('Save changes');
    expect(api.putDayPlan).not.toHaveBeenCalled();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('Delete asks first and says the bid counts stay', async () => {
    stored[TUE] = posted({ date: TUE });
    const { onSaved } = setup({ date: TUE });
    await screen.findByText('Login fails');
    await click('Delete standup');
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/bid counts stay/);
    expect(api.deleteDayPlan).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete standup' })); });
    expect(api.deleteDayPlan.mock.calls).toEqual([[TUE]]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect((await did()).value).toBe('');
    expect(screen.getByText('Missed')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Tue, Dec 22 standup' })));
  });

  it('a standup that is already gone is no failure', async () => {
    stored[TUE] = posted({ date: TUE });
    const { onSaved } = setup({ date: TUE });
    await screen.findByText('Login fails');
    api.deleteDayPlan.mockImplementationOnce(async () => { delete stored[TUE]; throw new ApiError(404, null, 'Daily plan not found'); });
    await click('Delete standup');
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete standup' })); });
    expect(await did()).toBeTruthy();
    expect(screen.queryByText(/not found/)).toBeNull();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('a failed delete says so and keeps the standup', async () => {
    stored[WED] = posted();
    const { onSaved } = setup();
    await screen.findByText('Login fails');
    api.deleteDayPlan.mockRejectedValueOnce(new ApiError(500, null));
    await click('Delete standup');
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete standup' })); });
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Login fails')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('StandupPanel moving on', () => {
  it('carries no typed text or open form to another day or person, or back', async () => {
    stored[WED] = posted();
    stored[TUE] = posted({ date: TUE, notes: 'Tuesday' });
    const { show, onDirtyChange } = setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    type(await did(), 'secret');
    show({ date: TUE });
    expect(await screen.findByText('Tuesday')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    show({ date: WED });
    expect(await screen.findByText('One intro call')).toBeTruthy();
    await click('Edit standup');
    type(await did(), 'secret');
    show({ date: WED, userId: 'u2' });
    expect(await screen.findByText('One intro call')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('reports not dirty on unmount', async () => {
    const { unmount, onDirtyChange } = setup();
    type(await did(), 'x');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});

describe('StandupPanel interviews of the day', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });

  it('lists the rounds; an unanswered one has the five answers, one without its own id a link', async () => {
    stored[WED] = plan({ todayInterviews: [
      round(), round({ interviewId: 'iv-b', roundId: '', companyName: 'Beta' }), round({ interviewId: 'iv-c', roundId: 'r-c', companyName: 'Gamma', state: 'completed' }),
    ] });
    setup();
    const list = await screen.findByRole('list', { name: 'Interviews' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    const acme = within(list).getByRole('group', { name: /Acme/ });
    expect(within(acme).getAllByRole('button').map((b) => b.textContent)).toEqual(ANSWERS);
    expect(within(list).getByRole('link', { name: 'Answer on the Interviews page' }).getAttribute('href')).toBe('/interviews?panel=iv-b');
    expect(screen.getAllByText('2 to update')).toHaveLength(2); // the interviews header and the facts line
  });

  it('readOnly lists the rounds without answers', async () => {
    stored[WED] = plan({ todayInterviews: [round()] });
    setup({ readOnly: true, userId: 'u2' });
    expect(await screen.findAllByText('1 to update')).toHaveLength(2);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an answer refreshes the day', async () => {
    stored[WED] = plan({ todayInterviews: [round()] });
    api.updateInterviewStage.mockImplementation(async () => { stored[WED] = plan({ todayInterviews: [round({ state: 'completed' })] }); });
    setup();
    await screen.findAllByText('1 to update');
    await click('Completed');
    await waitFor(() => expect(screen.queryAllByText('1 to update')).toHaveLength(0));
    expect(api.updateInterviewStage).toHaveBeenCalledWith('iv-a', 'r-a', { status: 'completed' });
  });

  it('does not post with an unanswered round: says why beside Post, focuses the round, keeps the text', async () => {
    stored[WED] = plan({ todayInterviews: [round({ state: 'completed' }), round({ roundId: 'r-b' })] });
    setup();
    type(await did(), 'mine');
    await click('Post standup');
    expect(api.putDayPlan).not.toHaveBeenCalled();
    const post = screen.getByRole('button', { name: 'Post standup' });
    expect(post.hasAttribute('disabled')).toBe(false);
    expect(document.getElementById(post.getAttribute('aria-describedby')!)!.textContent).toBe(BLOCK1);
    const group = document.getElementById('round-iv-a:r-b')!;
    await waitFor(() => expect(document.activeElement).toBe(within(group).getAllByRole('button')[0]));
    expect(group.scrollIntoView).toHaveBeenCalled();
    expect((await did()).value).toContain('mine');
  });

  it('a refused post turns the reason red and tells the focused round why; it resets once posted', async () => {
    stored[WED] = plan({ todayInterviews: [round()] });
    api.updateInterviewStage.mockImplementation(async () => { stored[WED] = plan({ todayInterviews: [round({ state: 'completed' })] }); });
    setup();
    type(await did(), 'mine');
    expect(screen.getByText(BLOCK1).className).toContain('text-amber-700');
    await click('Post standup');
    const why = screen.getByText(BLOCK1);
    expect(why.className).toContain('text-red-600');
    expect(document.getElementById('round-iv-a:r-a')!.getAttribute('aria-describedby')).toBe(why.id);
    await click('Completed');
    await waitFor(() => expect(screen.queryByText(BLOCK1)).toBeNull());
    await click('Post standup');
    expect(api.putDayPlan).toHaveBeenCalledTimes(1);
    stored[WED] = posted({ todayInterviews: [round({ roundId: 'r-b' })] }); // a later round ended meanwhile
    await act(async () => { await refresh(); });
    await click('Edit standup');
    expect(screen.getByText(BLOCK1).className).toContain('text-amber-700');
    expect(document.getElementById('round-iv-a:r-b')!.hasAttribute('aria-describedby')).toBe(false);
  });

  it('Save changes on an edited standup is held back the same way', async () => {
    stored[WED] = posted({ todayInterviews: [round()] });
    setup();
    await screen.findByText('Login fails');
    await click('Edit standup');
    type(await did(), 'changed');
    await click('Save changes');
    expect(api.putDayPlan).not.toHaveBeenCalled();
    expect(screen.getByText(BLOCK1).className).toContain('text-red-600');
    expect((await did()).value).toContain('changed');
  });

  it('says how many rounds wait', async () => {
    stored[WED] = plan({ todayInterviews: [round(), round({ roundId: 'r-b' })] });
    setup();
    await did();
    expect(screen.getByText('Answer 2 interviews on the Plans page before posting your standup.')).toBeTruthy();
    expect((await loaded()).textContent).toContain('2 to update');
  });

  it('shows no "to update" chip when nothing waits', async () => {
    setup();
    await did();
    expect(screen.queryByText(/to update/)).toBeNull();
  });

  it('a post the server refuses shows its reason and keeps the text', async () => {
    setup();
    const refused = new ApiError(409, { detail: BLOCK1 }, BLOCK1);
    api.putDayPlan.mockRejectedValueOnce(refused);
    type(await did(), 'mine');
    await click('Post standup');
    expect(toast.error).toHaveBeenCalledTimes(1);
    const [err, fallback] = toast.error.mock.calls[0];
    expect(friendlyMessage(err, fallback)).toBe(BLOCK1);
    expect((await did()).value).toContain('mine');
  });
});
