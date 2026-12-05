import { describe, expect, it } from 'vitest';
import { loginActions, loginChip } from './callerLogin';

describe('callerLogin', () => {
  it('maps each state to a chip', () => {
    expect(loginChip({ state: 'none', lastLoginAt: null }).label).toBe('No login');
    expect(loginChip({ state: 'temporary', lastLoginAt: null })).toMatchObject({ label: 'Temporary password', tone: 'warning' });
    expect(loginChip({ state: 'active', lastLoginAt: null }).title).toBe('Has not signed in yet.');
    expect(loginChip({ state: 'active', lastLoginAt: '2026-12-01T10:00:00Z' }).title).toMatch(/^Last sign-in .+\.$/);
    expect(loginChip({ state: 'closed', lastLoginAt: null }).label).toBe('Closed');
  });
  it('explains the temporary password, with and without a last sign-in', () => {
    const base = 'Still on the password a manager set. Ask them to change it in Settings.';
    expect(loginChip({ state: 'temporary', lastLoginAt: null }).title).toBe(base);
    const withDate = loginChip({ state: 'temporary', lastLoginAt: '2026-12-01T10:00:00Z' }).title;
    expect(withDate).toBe(`${base} Last sign-in ${new Date('2026-12-01T10:00:00Z').toLocaleDateString()}.`);
  });
  it('titles the closed chip', () => {
    expect(loginChip({ state: 'closed', lastLoginAt: null }).title).toBe('Sign-in is closed.');
  });
  it('marks an archived caller as unable to sign in, never green', () => {
    for (const state of ['none', 'temporary', 'active', 'closed'] as const) {
      const chip = loginChip({ state, lastLoginAt: null }, true);
      expect(chip.title.endsWith(' Archived: cannot sign in.')).toBe(true);
      expect(chip.tone).not.toBe('success');
    }
    expect(loginChip({ state: 'active', lastLoginAt: null }, true).tone).toBe('neutral');
    expect(loginChip({ state: 'active', lastLoginAt: null }, false).title).not.toContain('Archived');
  });
  it('offers the actions that fit the state', () => {
    expect(loginActions({ state: 'none', lastLoginAt: null })).toEqual(['create']);
    expect(loginActions({ state: 'temporary', lastLoginAt: null })).toEqual(['reset', 'close']);
    expect(loginActions({ state: 'active', lastLoginAt: null })).toEqual(['reset', 'close']);
    expect(loginActions({ state: 'closed', lastLoginAt: null })).toEqual(['reset', 'reopen']);
  });
});
