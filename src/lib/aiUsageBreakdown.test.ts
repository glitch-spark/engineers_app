import { describe, expect, it } from 'vitest';
import { DETAIL_OF, groupRows, type UsageRow } from './aiUsageBreakdown';

const row = (over: Partial<UsageRow>): UsageRow => ({
  userId: 'u1', userName: 'Priya', feature: 'resume', model: 'claude-sonnet-5-5', provider: 'anthropic',
  calls: 1, inputTokens: 0, outputTokens: 0, costUsd: 0, estimated: false, ...over,
});

describe('groupRows', () => {
  it('groups by user with claude/openai split', () => {
    const groups = groupRows([
      row({ costUsd: 0.3 }),
      row({ provider: 'openai', model: 'gpt-4o-mini', feature: 'cover_letter', costUsd: 0.1 }),
      row({ userId: 'u2', userName: 'Alex', provider: 'openai', model: 'gpt-4o-mini', costUsd: 0.5 }),
    ], 'user');
    expect(groups.map((g) => g.key)).toEqual(['u2', 'u1']);
    expect(groups[1]).toMatchObject({ name: 'Priya', claude: 0.3, openai: 0.1, providers: ['anthropic', 'openai'], calls: 2 });
    expect(groups[1].costUsd).toBeCloseTo(0.4);
    expect(groups[1].models).toEqual(['claude-sonnet-5-5', 'gpt-4o-mini']);
    expect(groups[1].rows).toHaveLength(2);
  });

  it('unattributed rows share one group', () => {
    const groups = groupRows([
      row({ userId: null, userName: 'Unattributed', costUsd: 0.1 }),
      row({ userId: null, userName: 'Unattributed', feature: 'screening', costUsd: 0.2 }),
    ], 'user');
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: 'unattributed', name: 'Unattributed' });
  });

  it('unknown provider counts in total only', () => {
    const [g] = groupRows([row({ provider: '', costUsd: 0.2 })], 'user');
    expect(g).toMatchObject({ claude: 0, openai: 0, costUsd: 0.2 });
  });

  it('groups by provider/feature/model use the raw field as key', () => {
    const rows = [row({ model: 'a', costUsd: 2 }), row({ model: 'b', costUsd: 1 }), row({ model: 'a', costUsd: 1 })];
    expect(groupRows(rows, 'model').map((g) => [g.key, g.name])).toEqual([['a', 'a'], ['b', 'b']]);
    expect(groupRows(rows, 'provider').map((g) => g.key)).toEqual(['anthropic']);
    expect(groupRows(rows, 'feature').map((g) => g.key)).toEqual(['resume']);
  });

  it('ties sort by name, case-insensitive', () => {
    const groups = groupRows([
      row({ userId: 'b', userName: 'Bob', costUsd: 1 }),
      row({ userId: 'a', userName: 'alice', costUsd: 1 }),
    ], 'user');
    expect(groups.map((g) => g.name)).toEqual(['alice', 'Bob']);
  });

  it('is estimated if any row is', () => {
    const [g] = groupRows([row({ costUsd: 1 }), row({ costUsd: 1, estimated: true })], 'user');
    expect(g.estimated).toBe(true);
  });

  it('empty input gives no groups', () => {
    expect(groupRows([], 'user')).toEqual([]);
  });
});

describe('DETAIL_OF', () => {
  it('drills users into features, everything else into users', () => {
    expect(DETAIL_OF).toEqual({ user: 'feature', provider: 'user', feature: 'user', model: 'user' });
  });
});
