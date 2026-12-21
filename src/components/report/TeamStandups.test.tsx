// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SWRConfig, useSWRConfig } from 'swr';
import type { TeamDay, TeamDayPerson } from '../../api/endpoints';

const api = vi.hoisted(() => ({ getTeamDay: vi.fn() }));
vi.mock('../../api/endpoints', () => api);

import DayStrip from './DayStrip';
import TeamStandups from './TeamStandups';

const [MON, TUE, WED, THU, SAT, SUN] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-26', '2026-12-27'];
const person = (name: string, over: Partial<TeamDayPerson> = {}): TeamDayPerson => ({
  userId: name, name, bids: 1175, planned: 1200, bidderBids: 40, interviews: 1,
  submitted: false, late: false, notes: '', blockers: '', next: '', ...over,
});
const done = (name: string, over: Partial<TeamDayPerson> = {}) => person(name, { submitted: true, notes: `${name} did it`, ...over });
const team = [person('Ana'), done('Ben'), done('Chloe', { blockers: 'Login fails' }), person('Dev')];
const day = (date: string, people: TeamDayPerson[], over: Partial<TeamDay> = {}): TeamDay => ({
  day: date, weekPosted: { [MON]: 4, [TUE]: 3, [WED]: 2, [THU]: 0, '2026-12-25': 0, [SAT]: 0 }, people, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T00:10:00Z')); // Wednesday, 6:10 PM in Chicago
  api.getTeamDay.mockImplementation(async (d: string) => day(d, team));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

let refresh: () => Promise<unknown>;
function Refresh() {
  const { mutate } = useSWRConfig();
  refresh = () => mutate(() => true);
  return null;
}
const setup = (date = WED) => {
  const onSelectDay = vi.fn();
  const cache = new Map();
  const ui = (d: string) => (
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
      <Refresh />
      <TeamStandups date={d} onSelectDay={onSelectDay} />
    </SWRConfig>
  );
  const { rerender } = render(ui(date));
  return { onSelectDay, show: (d: string) => rerender(ui(d)) };
};
const names = async () => (await screen.findAllByRole('heading', { level: 3 })).map((h) => h.textContent);
const strip = () => within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button').map((b) => b.textContent);

describe('TeamStandups', () => {
  it('lists people with blockers first, then posted, then not posted', async () => {
    setup();
    expect(await names()).toEqual(['Chloe', 'Ben', 'Ana', 'Dev']);
    const chloe = screen.getByRole('heading', { name: 'Chloe' }).closest('li')!;
    expect(within(chloe).getByText('Has a blocker')).toBeTruthy();
    expect(within(chloe).getByText('Login fails')).toBeTruthy();
    expect(within(chloe).getByText('1,175 of 1,200 bids, 40 bidder bids, 1 interview')).toBeTruthy();
    expect(within(screen.getByRole('heading', { name: 'Ana' }).closest('li')!).getByText('Due now')).toBeTruthy();
  });

  it('names who it waits for after 6 PM', async () => {
    setup();
    expect(await screen.findByText('Waiting for Ana, Dev')).toBeTruthy();
  });

  it('names who it waits for on a past day', async () => {
    vi.setSystemTime(new Date('2026-12-23T20:00:00Z'));
    setup(TUE);
    expect(await screen.findByText('Waiting for Ana, Dev')).toBeTruthy();
    expect(screen.getAllByText('Missed')).toHaveLength(2);
  });

  it('waits for nobody before 6 PM', async () => {
    vi.setSystemTime(new Date('2026-12-23T20:00:00Z'));
    setup();
    await names();
    expect(screen.queryByText(/Waiting for/)).toBeNull();
    expect(screen.getAllByText('Due 6 PM')).toHaveLength(2);
  });

  it('says when everyone posted', async () => {
    api.getTeamDay.mockResolvedValue(day(WED, [done('Ben'), done('Ana', { late: true })]));
    setup();
    expect(await screen.findByText('Everyone posted')).toBeTruthy();
    expect(screen.getByText('Posted late')).toBeTruthy();
  });

  it('labels every day from one request', async () => {
    const { onSelectDay } = setup();
    await names();
    expect(strip()).toEqual([
      'Mon, Dec 214 of 4 posted', 'Tue, Dec 223 of 4 posted', 'Wed, Dec 23, today2 of 4 posted',
      'Thu, Dec 24Upcoming', 'Fri, Dec 25Upcoming', 'Sat, Dec 26Upcoming',
    ]);
    expect(api.getTeamDay.mock.calls).toEqual([[WED]]);
    fireEvent.click(screen.getByRole('button', { name: /Dec 22/ }));
    expect(onSelectDay.mock.calls).toEqual([[TUE]]);
  });

  it('a future day has no list', async () => {
    setup(THU);
    expect(await screen.findByText('Standups come in at the end of the day.')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });

  it('a Sunday asked for by link is neither missed nor waited for', async () => {
    vi.setSystemTime(new Date('2026-12-29T00:10:00Z'));
    setup(SUN);
    expect(await names()).toEqual(['Chloe', 'Ben', 'Ana', 'Dev']);
    expect(screen.queryByText(/Missed|Due|Waiting/)).toBeNull();
    expect(strip().at(-1)).toBe('Sun, Dec 272 posted');
  });

  it('shows loading, then an error with Retry', async () => {
    api.getTeamDay.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    setup();
    expect(screen.getByRole('status').textContent).toBe('Loading standups…');
    expect(await screen.findByText("Couldn't load the standups")).toBeTruthy();
    expect(strip()).toHaveLength(6);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    expect(await names()).toHaveLength(4);
  });

  it('a failed step to another day never shows the last day as this one', async () => {
    const { show } = setup();
    await names();
    api.getTeamDay.mockRejectedValue(new TypeError('Failed to fetch'));
    show(TUE);
    expect(await screen.findByText("Couldn't load the standups")).toBeTruthy();
    expect(screen.queryByText('Chloe')).toBeNull();
  });

  it('a step to another day keeps the last one, dimmed, and says it is loading', async () => {
    const { show } = setup();
    await names();
    expect(screen.queryByText('Loading standups…')).toBeNull();
    let land = () => {};
    api.getTeamDay.mockImplementationOnce((d: string) => new Promise((ok) => { land = () => ok(day(d, team)); }));
    show(TUE);
    expect(screen.getByRole('heading', { name: 'Wed, Dec 23 standups' })).toBeTruthy();
    expect(screen.getByText('Login fails').closest('[inert]')?.getAttribute('aria-busy')).toBe('true');
    const status = screen.getByText('Loading standups…');
    expect(status.closest('[role="status"]')).toBeTruthy();
    expect(status.closest('[inert], [aria-busy]')).toBeNull();
    await act(async () => land());
    expect(screen.getByRole('heading', { name: 'Tue, Dec 22 standups' })).toBeTruthy();
    expect(screen.queryByText('Loading standups…')).toBeNull();
  });

  it('a failed refresh says so, with Retry, above the standups it keeps', async () => {
    setup();
    await names();
    api.getTeamDay.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(async () => { await refresh().catch(() => {}); });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain("Couldn't refresh the standups.");
    expect(alert.compareDocumentPosition(screen.getByText('Login fails')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await names()).toHaveLength(4);
  });

  it('says when there is no team yet', async () => {
    api.getTeamDay.mockResolvedValue(day(WED, []));
    setup();
    expect(await screen.findByText('No teammates yet')).toBeTruthy();
    expect(screen.queryByText('Everyone posted')).toBeNull();
  });
});

describe('DayStrip', () => {
  it('marks the selected day, and picks only another one', () => {
    const onSelect = vi.fn();
    render(<DayStrip days={[{ date: TUE, note: 'Posted' }, { date: SUN, note: '' }]} selected={TUE} onSelect={onSelect} />);
    const [tue, sun] = screen.getAllByRole('button');
    expect([tue, sun].map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(sun.textContent).toBe('Sun, Dec 27');
    fireEvent.click(tue);
    fireEvent.click(sun);
    expect(onSelect.mock.calls).toEqual([[SUN]]);
  });
});
