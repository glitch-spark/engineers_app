import { describe, expect, it } from 'vitest';
import { PLAN_KEYS, planView } from './planView';

type Rest = { tab?: string | null; day?: string | null };
const staff = (user: string | null, view: string | null = null, { tab = null, day = null }: Rest = {}) =>
  planView({ isAdmin: false, userId: 'me', user, view, tab, day });
const admin = (user: string | null, view: string | null = null, { tab = null, day = null }: Rest = {}) =>
  planView({ isAdmin: true, userId: 'adm', user, view, tab, day });

describe('planView (Plans)', () => {
  it('staff land on their own, editable board', () => {
    expect(staff(null)).toEqual({ viewUser: undefined, readOnly: false, teamView: false, tab: 'weekly' });
  });
  it('staff open the team table with view=team', () => {
    expect(staff(null, 'team')).toEqual({ viewUser: undefined, readOnly: false, teamView: true, tab: 'weekly' });
  });
  it("a teammate's board is read-only for staff", () => {
    expect(staff('u2')).toEqual({ viewUser: 'u2', readOnly: true, teamView: false, tab: 'weekly' });
    expect(staff('u2', 'team')).toEqual({ viewUser: 'u2', readOnly: true, teamView: false, tab: 'weekly' });
  });
  it('their own id is their own, editable board', () => {
    expect(staff('me')).toEqual({ viewUser: undefined, readOnly: false, teamView: false, tab: 'weekly' });
  });
  it('admins land on the team table and read every board', () => {
    expect(admin(null)).toEqual({ viewUser: undefined, readOnly: true, teamView: true, tab: 'weekly' });
    expect(admin('u2')).toEqual({ viewUser: 'u2', readOnly: true, teamView: false, tab: 'weekly' });
  });
  it('opens Weekly unless the URL asks for Daily, by tab or by day', () => {
    expect(staff(null).tab).toBe('weekly');
    expect(staff(null, null, { tab: 'nope' }).tab).toBe('weekly');
    expect(staff(null, null, { tab: 'daily' }).tab).toBe('daily');
    expect(staff('u2', null, { day: '2026-12-22' }).tab).toBe('daily');
    expect(admin(null, null, { day: '2026-12-22' })).toEqual({ viewUser: undefined, readOnly: true, teamView: true, tab: 'daily' });
  });
  it("an admin's view=setup is on Weekly; staff asking for it get what the rest of the URL says", () => {
    expect(admin(null, 'setup', { tab: 'daily' }).tab).toBe('weekly');
    expect(staff(null, 'setup', { tab: 'daily' })).toEqual({ viewUser: undefined, readOnly: false, teamView: false, tab: 'daily' });
  });
});

it("a saved goal or standup also refreshes the admin's team list on Home", () => {
  expect(PLAN_KEYS).toContain('team-today');
});
