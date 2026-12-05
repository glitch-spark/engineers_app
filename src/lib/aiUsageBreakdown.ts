import type { AiUsageReport } from '../api/endpoints';

export type GroupBy = 'user' | 'provider' | 'feature' | 'model';
export type UsageRow = AiUsageReport['rows'][number];

/** What a group's row opens into: a user's features; everyone behind a provider, feature or model. */
export const DETAIL_OF: Record<GroupBy, GroupBy> = { user: 'feature', provider: 'user', feature: 'user', model: 'user' };

export interface UsageGroup {
  /** user: userId ?? "unattributed"; otherwise the raw provider / feature / model ("" kept). */
  key: string;
  /** user: userName; otherwise the key (the view turns it into a label). */
  name: string;
  claude: number;
  openai: number;
  /** Every row, whatever its provider: Claude + OpenAI can fall short of it. */
  costUsd: number;
  calls: number;
  providers: string[];
  models: string[];
  estimated: boolean;
  rows: UsageRow[];
}

const keyOf = (r: UsageRow, by: GroupBy) => (by === 'user' ? r.userId ?? 'unattributed' : r[by]);

/** The report's user x feature x model rows summed per `by`, most expensive first. */
export function groupRows(rows: UsageRow[], by: GroupBy): UsageGroup[] {
  const groups = new Map<string, UsageGroup & { p: Set<string>; m: Set<string> }>();
  for (const r of rows) {
    const key = keyOf(r, by);
    let g = groups.get(key);
    if (!g) {
      g = { key, name: by === 'user' ? r.userName : key, claude: 0, openai: 0, costUsd: 0, calls: 0,
        providers: [], models: [], estimated: false, rows: [], p: new Set(), m: new Set() };
      groups.set(key, g);
    }
    if (r.provider === 'anthropic') g.claude += r.costUsd;
    if (r.provider === 'openai') g.openai += r.costUsd;
    g.costUsd += r.costUsd;
    g.calls += r.calls;
    g.estimated ||= r.estimated;
    g.p.add(r.provider);
    g.m.add(r.model);
    g.rows.push(r);
  }
  return [...groups.values()]
    .map(({ p, m, ...g }) => ({ ...g, providers: [...p].sort(), models: [...m].sort() }))
    .sort((a, b) => b.costUsd - a.costUsd || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
