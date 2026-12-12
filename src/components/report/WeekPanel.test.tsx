// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import WeekPanel from './WeekPanel';

vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), getWeekPlan: vi.fn(), putWeekPlan: vi.fn(), putTeamWeek: vi.fn(), getDayPlans: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const counts = { bidsSelf: 0, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, bidsBidder: 0, interviewsSelf: 0, interviewsCaller: 0 };
const plan = {
  weekStart: '2026-11-16', exists: false, draft: true, userId: 'u', goal: counts, done: counts,
  routines: [{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }],
  weeklyGoals: [{ id: 'g0', text: 'Old goal', kind: 'check', target: null, archived: true }], progress: {}, recapNotes: '', stages: { self: {}, caller: {} }, days: [],
};

describe('WeekPanel', () => {
  it('shows the draft banner and saves routines / weeklyGoals, new items without ids', async () => {
    vi.mocked(api.getWeekPlan).mockResolvedValue(plan as never);
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <WeekPanel weekStart="2026-11-16" mode="own" open onClose={() => {}} onSaved={() => {}} />
      </SWRConfig>,
    );
    expect(await screen.findByText(/Copied from last week — save to keep/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /add item/i })[1]);
    fireEvent.change(screen.getByLabelText('Weekly to-do item 1'), { target: { value: '  Ship it ' } });
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const body = vi.mocked(api.putWeekPlan).mock.calls[0][1] as unknown as Record<string, unknown>;
    expect(body.routines).toEqual([{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }]);
    expect(body.weeklyGoals).toEqual([{ text: 'Ship it', kind: 'check', target: null, archived: false }]);
    expect(JSON.stringify(body)).not.toContain('Old goal');
    expect(body).not.toHaveProperty('goalItems');
    expect(body).not.toHaveProperty('dailyGoal');
  });

  const renderPanel = (mode: 'own' | 'admin' | 'view', over: object = {}, onClose = () => {}) => {
    vi.mocked(api.getWeekPlan).mockResolvedValue({ ...plan, draft: false, exists: true, recapNotes: 'old', goal: { ...counts, bidsSelf: 5, bidsSelfUs: 5, interviewsCaller: 2 }, ...over } as never);
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <WeekPanel weekStart="2026-11-16" userId="u1" mode={mode} open onClose={onClose} onSaved={() => {}} />
      </SWRConfig>,
    );
  };

  it('Save week is held while a choice item has invalid options', async () => {
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: true, routines: [{ id: 'r1', text: 'Status', kind: 'choice', options: ['Only'], target: null, archived: false }] });
    const options = await screen.findByLabelText('Daily to-do item 1 options');
    const save = screen.getByRole('button', { name: /save week/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(options, { target: { value: 'Yes, No' } });
    expect(save.disabled).toBe(false);
  });

  // Self bids by location are typed per day (user, 2026-11-30), the unit of the admin's grid: 1,100 a week is
  // 200 a day Mon-Fri plus 100 on Saturday.
  const week = { goal: { ...counts, bidsSelf: 1100 }, satGoal: { bidsSelf: 100, bidsBidder: 0 } };
  const profiles = (...regions: string[]) => vi.mocked(api.getDayPlans).mockResolvedValue({ weekStart: '2026-11-16', days: [],
    profiles: regions.map((region, i) => ({ id: `p${i}`, name: `P${i}`, region, archived: false })) } as never);
  const saveButton = () => screen.getByRole('button', { name: /save week/i }) as HTMLButtonElement;
  const savedGoal = async () => {
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    return (vi.mocked(api.putWeekPlan).mock.calls[0][1] as unknown as { goal: Record<string, number> }).goal;
  };

  it('the person splits the self bids per day across their locations; the week amounts follow', async () => {
    profiles('US', 'EU');
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: false, ...week });
    const us = await screen.findByLabelText('Self bids US per day');
    expect(screen.queryByLabelText('Self bids LATAM per day')).toBeNull(); // no LATAM profile
    fireEvent.change(us, { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('Self bids EU per day'), { target: { value: '50' } });
    expect(screen.getByText('Week: US 825 · EU 275 · other 0')).toBeTruthy();
    expect(screen.queryByText(/not in any region|Other \/ no region|more than the daily total/)).toBeNull();
    expect(await savedGoal()).toMatchObject({ bidsSelf: 1100, bidsSelfUs: 825, bidsSelfEu: 275 });
  });

  it('over the daily total blocks Save; under it, with every profile in US / EU / LATAM, warns', async () => {
    profiles('US', 'EU');
    renderPanel('own', { plansOwnWeek: false, ...week });
    const us = await screen.findByLabelText('Self bids US per day');
    fireEvent.change(us, { target: { value: '250' } });
    expect(screen.getByRole('alert').textContent).toBe('50 / day more than the daily total');
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(us, { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Self bids EU per day'), { target: { value: '50' } });
    const warn = screen.getByText(/not in any region/);
    expect(warn.textContent).toBe('50 / day not in any region: US + EU targets will add up to less than the total');
    expect(warn.className).toContain('amber');
    expect(saveButton().disabled).toBe(false); // a warning, not a block
  });

  it('a split that fills the week is never over, whatever its days round to (an admin rescale)', async () => {
    profiles('US', 'EU');
    // 77 a week, 13 a day + 12 Sat; the admin's rescale left US 7 + EU 70, whose days round to 2 + 12 = 14
    renderPanel('own', { plansOwnWeek: false, goal: { ...counts, bidsSelf: 77, bidsSelfUs: 7, bidsSelfEu: 70 }, satGoal: { bidsSelf: 12, bidsBidder: 0 } });
    await screen.findByLabelText('Self bids US per day');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/not in any region/)).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it('with a profile outside US / EU / LATAM the rest of the day is theirs: a plain note, no warning', async () => {
    profiles('US', 'Canada');
    renderPanel('own', { plansOwnWeek: false, ...week });
    fireEvent.change(await screen.findByLabelText('Self bids US per day'), { target: { value: '150' } });
    expect(screen.getByText('Other / no region: 50 / day')).toBeTruthy();
    expect(screen.queryByText(/not in any region/)).toBeNull();
  });

  it('every profile in one location: no boxes, and saving puts the whole total there', async () => {
    profiles('US', 'US');
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: false, ...week, goal: { ...week.goal, bidsSelfUs: 200 } }); // a week typed as 200
    expect(await screen.findByText('All 200 / day count as US')).toBeTruthy();
    expect(screen.queryByLabelText('Self bids US per day')).toBeNull();
    expect(await savedGoal()).toMatchObject({ bidsSelf: 1100, bidsSelfUs: 1100, bidsSelfEu: 0, bidsSelfLatam: 0 });
  });

  it("the admin sees the person's split per day, read-only, and never sends it", async () => {
    profiles('US', 'EU');
    vi.mocked(api.putTeamWeek).mockResolvedValue({ results: [{ ok: true }] } as never);
    renderPanel('admin', { plansOwnWeek: false, ...week, goal: { ...week.goal, bidsSelfUs: 825, bidsSelfEu: 275 } });
    expect(await screen.findByText('Week: US 825 · EU 275 · other 0')).toBeTruthy();
    expect(screen.queryByLabelText('Self bids US per day')).toBeNull();
    expect(screen.getByText('150')).toBeTruthy();
    expect(screen.getByText('50')).toBeTruthy();
  });

  const SAVED_BANNER = 'Planned by your admin. You can change the numbers and add your own to-dos.';

  it('own + plansOwnWeek false + saved: the numbers and the recap are editable, Save sends both', async () => {
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: false, ...week }); // 1,100 = 200 a day Mon-Fri + 100 on Saturday
    expect(await screen.findByText(SAVED_BANNER)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bids / day'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Saturday extra bids'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Bidder bids / day'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Interviews this week'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Recap notes'), { target: { value: 'new recap' } });
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const body = vi.mocked(api.putWeekPlan).mock.calls[0][1] as unknown as Record<string, unknown>;
    expect(body.recapNotes).toBe('new recap');
    expect(body.goal).toMatchObject({ bidsSelf: 1370, bidsBidder: 150, interviewsSelf: 4 }); // 250 x 5 + 120; 30 x 5
    expect(body.satGoal).toMatchObject({ bidsSelf: 120 });
  });

  it('planned person: retyping Bids / day keeps their split, even when typing passes through a smaller number', async () => {
    profiles('US', 'EU');
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: false, ...week, goal: { ...week.goal, bidsSelfUs: 825, bidsSelfEu: 275 } });
    const daily = await screen.findByLabelText('Bids / day');
    fireEvent.change(daily, { target: { value: '2' } }); // typing 250 passes through 2
    expect(screen.getByRole('alert').textContent).toMatch(/more than the daily total/); // flagged, Save waits, nothing dropped
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(daily, { target: { value: '250' } });
    expect(await savedGoal()).toMatchObject({ bidsSelf: 1350, bidsSelfUs: 825, bidsSelfEu: 275 });
  });

  it('planned person: an admin count / hours item gets a target box, its name stays locked; a check item has none', async () => {
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', {
      plansOwnWeek: false,
      routines: [
        { id: 'r1', text: 'Citizen contact', kind: 'count', target: 50, archived: false, addedBy: 'admin' },
        { id: 'r2', text: 'Check inbox', kind: 'check', target: null, archived: false, addedBy: 'admin' },
      ],
      weeklyGoals: [{ id: 'g1', text: 'Outreach', kind: 'count', target: 250, archived: false, addedBy: 'admin' }],
    });
    const target = await screen.findByLabelText('Citizen contact target');
    expect(screen.queryByLabelText('Daily to-do item 1')).toBeNull(); // the name is not an input
    expect(screen.queryByLabelText('Check inbox target')).toBeNull();
    fireEvent.change(target, { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Outreach target'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const body = vi.mocked(api.putWeekPlan).mock.calls[0][1] as unknown as { routines: Record<string, unknown>[]; weeklyGoals: Record<string, unknown>[] };
    expect(body.routines[0]).toMatchObject({ id: 'r1', text: 'Citizen contact', kind: 'count', target: 80, addedBy: 'admin' });
    expect(body.routines[1]).toMatchObject({ id: 'r2', kind: 'check', target: null });
    expect(body.weeklyGoals[0]).toMatchObject({ id: 'g1', target: 300, addedBy: 'admin' });
  });

  it('planned person: admin items are locked, own items editable, Add item adds an own item, Save sends both', async () => {
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', {
      plansOwnWeek: false,
      routines: [
        { id: 'r1', text: 'Admin routine', kind: 'check', target: null, archived: false, addedBy: 'admin' },
        { id: 'r2', text: 'Mine', kind: 'check', target: null, archived: false, addedBy: 'self' },
      ],
    });
    expect(await screen.findByText('Admin routine')).toBeTruthy();
    expect(screen.getAllByText('🔒').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/^daily to-do item \d+$/i)).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add my item' })[0]);
    fireEvent.change(screen.getByLabelText('Daily to-do item 2'), { target: { value: 'New one' } });
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
    const body = vi.mocked(api.putWeekPlan).mock.calls[0][1] as unknown as { routines: Record<string, unknown>[] };
    expect(body.routines).toHaveLength(3);
    expect(body.routines[0]).toMatchObject({ id: 'r1', text: 'Admin routine', addedBy: 'admin' });
    expect(body.routines[2]).toMatchObject({ text: 'New one', addedBy: 'self' });
  });

  it('planned person before the week is published: no Add item, no Save, no number boxes', async () => {
    renderPanel('own', { plansOwnWeek: false, exists: false });
    expect(await screen.findByText('Planned by your admin')).toBeTruthy(); // the exact short banner
    expect(screen.queryByLabelText('Bids / day')).toBeNull();
    expect(screen.queryByLabelText('Interviews this week')).toBeNull();
    expect(screen.queryByRole('button', { name: /add (my )?item/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /save week/i })).toBeNull();
  });

  it('own + plansOwnWeek false + not saved: recap read-only, no Save', async () => {
    renderPanel('own', { plansOwnWeek: false, exists: false });
    expect(await screen.findByText('Planned by your admin')).toBeTruthy();
    expect(screen.queryByLabelText('Recap notes')).toBeNull();
    expect(screen.queryByRole('button', { name: /save week/i })).toBeNull();
  });

  it('own + plansOwnWeek true: Save week calls putWeekPlan', async () => {
    vi.mocked(api.putWeekPlan).mockResolvedValue(plan as never);
    renderPanel('own', { plansOwnWeek: true });
    await screen.findByLabelText('Bidder bids / day');
    expect(screen.queryByText('Planned by your admin')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putWeekPlan).toHaveBeenCalled());
  });

  it('admin: editable, Save sends one team row, recap read-only', async () => {
    vi.mocked(api.putTeamWeek).mockResolvedValue({ results: [{ userId: 'u1', ok: true, error: null }] });
    renderPanel('admin', { plansOwnWeek: false });
    expect(screen.queryByLabelText('Recap notes')).toBeNull();
    fireEvent.change(await screen.findByLabelText('Bids / day'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Interviews this week'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putTeamWeek).toHaveBeenCalled());
    const [week, rows] = vi.mocked(api.putTeamWeek).mock.calls[0];
    expect(week).toBe('2026-11-16');
    expect(rows).toEqual([{
      // 9 a day Mon–Fri + the older plan's even Saturday share (ceil(5 / 6) = 1), kept as shown
      userId: 'u1', plansOwnWeek: false, goal: { bidsSelf: 46, bidsBidder: 0, interviewsSelf: 3 },
      routines: [{ id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false }], weeklyGoals: [], exists: true, removedIds: [],
      satGoal: { bidsSelf: 1, bidsBidder: null },
    }]);
  });

  it('admin: archiving a saved own item sends its id in removedIds', async () => {
    vi.mocked(api.putTeamWeek).mockResolvedValue({ results: [{ userId: 'u1', ok: true, error: null }] });
    renderPanel('admin', { plansOwnWeek: false, routines: [
      { id: 'r1', text: 'Check inbox', kind: 'check', target: null, archived: false, addedBy: 'admin' },
      { id: 'r2', text: 'Discord', kind: 'check', target: null, archived: false, addedBy: 'self' },
    ] });
    fireEvent.click(await screen.findByRole('button', { name: 'Archive Daily to-do item 2' }));
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    await waitFor(() => expect(api.putTeamWeek).toHaveBeenCalled());
    const [, rows] = vi.mocked(api.putTeamWeek).mock.calls[0];
    expect(rows[0].removedIds).toEqual(['r2']);
    expect(rows[0].routines.map((i) => i.id)).toEqual(['r1']);
  });

  it('admin: a failed row shows its error and keeps the panel open', async () => {
    const onClose = vi.fn();
    vi.mocked(api.putTeamWeek).mockResolvedValue({ results: [{ userId: 'u1', ok: false, error: 'Too many items' }] });
    renderPanel('admin', {}, onClose);
    await screen.findByLabelText('Bids / day');
    fireEvent.click(screen.getByRole('button', { name: /save week/i }));
    expect((await screen.findByRole('alert')).textContent).toContain('Too many items');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('view: read-only with Close only', async () => {
    renderPanel('view');
    await screen.findByText('Check inbox');
    expect(screen.queryByRole('button', { name: /save week/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.queryByLabelText('Bidder bids / day')).toBeNull();
  });
});
