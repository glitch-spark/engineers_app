import { describe, expect, it } from 'vitest';
import { loginActions, loginChip } from './callerLogin';

describe('callerLogin', () => {
  it('maps each state to a chip', () => {
    expect(loginChip({ state: 'none', lastLoginAt: null }).label).toBe('No login');
    expect(loginChip({ state: 'temporary', lastLoginAt: null })).toMatchObject({ label: 'Temporary password', tone: 'warning' });
    expect(loginChip({ state: 'active', lastLoginAt: null }).title).toBe('Has not signed in yet');
    expect(loginChip({ state: 'active', lastLoginAt: '2026-12-01T10:00:00Z' }).title).toMatch(/^Last sign-in /);
    expect(loginChip({ state: 'closed', lastLoginAt: null }).label).toBe('Closed');
  });
  it('offers the actions that fit the state', () => {
    expect(loginActions({ state: 'none', lastLoginAt: null })).toEqual(['create']);
    expect(loginActions({ state: 'temporary', lastLoginAt: null })).toEqual(['reset', 'close']);
    expect(loginActions({ state: 'active', lastLoginAt: null })).toEqual(['reset', 'close']);
    expect(loginActions({ state: 'closed', lastLoginAt: null })).toEqual(['reset', 'reopen']);
  });
});
