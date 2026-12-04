# AI usage breakdown table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the AI usage tab's you-vs-team frame, stacked bar chart and flat user×feature×model table with one grouped breakdown table (per user / provider / feature / model, with a Claude vs OpenAI split and an expandable drill-down).

**Architecture:** Frontend only. A pure helper `groupRows` aggregates the existing `GET /ai-usage` `rows` client-side. `AiUsageCard` renders provider tiles, a group-by `Segmented` control, and the grouped table. `Statistics` renders `<AiUsageCard />` alone. `FramedTab` and `StatsFrame` are deleted.

**Tech Stack:** React 18, TypeScript, Tailwind, SWR, Vitest + Testing Library (jsdom).

**Spec:** `docs/superpowers/specs/2026-12-04-ai-usage-breakdown-design.md`

## Global Constraints

- No charts: no `recharts` import left in `AiUsageCard.tsx`.
- No API change: `api.getAiUsage` / `AiUsageReport` stay as they are; `getStatsView` / `StatsView` in `endpoints.ts` stay (ConversionTab.test mocks it).
- Provider keys: `anthropic` → "Claude", `openai` → "OpenAI" (existing `providerLabel`).
- Group-by options, in order: User (default), Provider, Feature, Model.
- Drill-down dimension: user → feature; provider, feature, model → user.
- Pivot columns (Claude / OpenAI) are hidden when grouped by Provider or when a provider filter is on.
- Provider tile click toggles the URL filter: `f.patch({ providers: p })`, or `''` when already the only one selected.
- Verify with `npm run lint` and `npx vitest run src/components/statistics src/pages src/lib`.

## Review Focus

1. Rows whose `provider` is `''` or something other than anthropic/openai: Total must still include them even though Claude + OpenAI won't add up to it. Tested in Task 1 (`unknown provider counts in total only`).
2. Unattributed rows (`userId: null`): one group per period, keyed `unattributed`, shown as "Unattributed". Tested in Task 1.
3. Empty `rows` (filters match nothing): keep the existing "No AI calls…" message and render no table. Tested in Task 2.
4. Changing group-by while a row is expanded: collapse it (the key belongs to the other dimension). Tested in Task 2.
5. Provider filter on (`?providers=openai`): pivot columns hidden and the Claude tile dimmed with "—". Tested in Task 2.

---

### Task 1: `groupRows` aggregation helper

**Files:**
- Create: `src/lib/aiUsageBreakdown.ts`
- Test: `src/lib/aiUsageBreakdown.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type GroupBy = 'user' | 'provider' | 'feature' | 'model';
  export const DETAIL_OF: Record<GroupBy, GroupBy>; // { user: 'feature', provider: 'user', feature: 'user', model: 'user' }
  export type UsageRow = AiUsageReport['rows'][number];
  export interface UsageGroup {
    key: string;        // user: userId ?? 'unattributed'; provider/feature/model: the raw field ('' kept as '')
    name: string;       // user: userName; else same as key (the component maps it to a label)
    claude: number;     // cost of rows with provider 'anthropic'
    openai: number;     // cost of rows with provider 'openai'
    costUsd: number;    // all rows
    calls: number;
    providers: string[]; // distinct, sorted
    models: string[];    // distinct, sorted
    estimated: boolean;  // any row estimated
    rows: UsageRow[];
  }
  export function groupRows(rows: UsageRow[], by: GroupBy): UsageGroup[]; // costUsd desc, then name asc (case-insensitive)
  ```

- [ ] **Step 1: Write failing tests** in `src/lib/aiUsageBreakdown.test.ts` with a fixture `row(over)` builder:
  - `groups by user with claude/openai split`: two rows for user `u1` (anthropic 0.3, openai 0.1) and one for `u2` (openai 0.5) → `[u2, u1]`, u1 `{ claude: 0.3, openai: 0.1, costUsd: 0.4, providers: ['anthropic','openai'] }`.
  - `unattributed rows share one group`: two rows with `userId: null, userName: 'Unattributed'` → one group, `key: 'unattributed'`.
  - `unknown provider counts in total only`: row with `provider: ''`, cost 0.2 → `{ claude: 0, openai: 0, costUsd: 0.2 }`.
  - `groups by provider/feature/model use the raw field as key`: by `'model'` → keys equal the `model` values.
  - `ties sort by name`: equal costs → name order `['alice','Bob']`.
  - `estimated if any row is`.
  - `DETAIL_OF` equals `{ user: 'feature', provider: 'user', feature: 'user', model: 'user' }`.
  - empty input → `[]`.
- [ ] **Step 2:** `npx vitest run src/lib/aiUsageBreakdown.test.ts`. Expect FAIL (module not found).
- [ ] **Step 3:** Implement in `src/lib/aiUsageBreakdown.ts` with one `Map` pass, then sort.
- [ ] **Step 4:** Re-run. Expect PASS.
- [ ] **Step 5:** Commit: `git add src/lib/aiUsageBreakdown.ts src/lib/aiUsageBreakdown.test.ts && git commit -m "feat(stats): groupRows helper for AI usage breakdown"`

### Task 2: Rewrite `AiUsageCard` as the breakdown view

**Files:**
- Modify: `src/components/statistics/AiUsageCard.tsx` (whole file)
- Test: `src/components/statistics/AiUsageCard.test.tsx` (rewrite)

**Interfaces:**
- Consumes: `groupRows`, `DETAIL_OF`, `GroupBy`, `UsageGroup` from Task 1.
- Produces: `export default function AiUsageCard()`. No props: the `embedded` prop is removed, and it always renders `<StatsFilterBar f={f} before={selects} />`.

Keep: `FEATURE_LABELS` / `featureLabel` / `modelLabel` / `providerLabel`, `useStatsFilters('ai')`, the SWR fetch and key, the filter `selects`, the error / loading / empty states, the estimated / unpriced footnote, `Tile`, `usd`, `count`. Remove: recharts, `useChartTheme`, the `StackBy` / `SERIES_*` / `OTHER_*` constants, the `points` memo, `SortKey` / `COLUMNS` / sort state, `ROW_LIMIT` / `showAll`, and the table.

Layout (match the prototype):
1. Tiles grid `grid-cols-2 sm:grid-cols-4`: Total cost (hint: calls · avg/call) · Claude · OpenAI · Top spender (first `groupRows(rows,'user')` group with key ≠ `unattributed`: name, cost, % of total).
   - Provider tiles are `<button type="button" aria-pressed>`. Value = that provider's `costUsd` from `groupRows(rows,'provider')`, else "—". Hint: `% of spend · N calls`. A 6px meter fills to its share. Dimmed with `opacity-50` when another provider is the only one filtered. Click toggles the filter (Global Constraints).
2. Panel header: `<h3>Spend by {groupBy}</h3>` plus `<Segmented label="Group by" …>` (state `groupBy`, default `'user'`; changing it also resets `open` to `null`).
3. Grouped table inside the `table-wrap overflow-x-auto`, using a real `<table>`. Columns: name · [Claude · OpenAI] · Total · Share (two-segment bar, Claude `bg-orange-500` / OpenAI `bg-blue-600`, widths = part / largest group's `costUsd`, then `%` of total) · Calls · Avg/call.
   - The name cell is a `<button aria-expanded>` with a chevron. Clicking it toggles `open` (the group key; one open at a time).
   - The expanded row is a `<tr><td colSpan>` holding a nested table of `groupRows(group.rows, DETAIL_OF[groupBy])`: name · provider pill (Claude / OpenAI / Both / provider label) · models (mono, comma-joined) · calls · cost · % of row.
   - Group display name: user → `name` (muted italic for `unattributed`); provider → `providerLabel`; feature → `featureLabel`; model → `modelLabel`. Estimated groups keep the `*` after the cost.
   - `<tfoot>` total row: Claude / OpenAI totals (from the provider groups), Total, 100%, calls, avg.
4. `rows.length === 0` → keep the existing empty message, no table.

- [ ] **Step 1: Rewrite tests.** Keep the mocks and the `show(url)` helper (drop the `embedded` arg and the `ResizeObserver` stubs). `REPORT.rows` = three rows: Priya/anthropic/resume/claude-sonnet-5-5 $0.30, Priya/openai/cover_letter/gpt-4o-mini $0.10, Alex/openai/screening/gpt-4o-mini $0.05; totals to match. Tests:
  - `sends the providers chosen in the URL` (keep as is).
  - `renders its own filter bar with the breakdown filters`: Users / Features / Models / Providers labels and `getByLabelText('Filters')`.
  - `one row per user with Claude and OpenAI split`: `findByRole('button', { name: /Priya/ })`, and the Priya row's cells contain `$0.30`, `$0.10`, `$0.40`.
  - `expanding a user shows its features`: click the Priya button → `aria-expanded="true"`, "Resume" and "Cover letter" visible.
  - `group by provider hides the pivot columns`: click radio `Provider` → no `columnheader` named "Claude"; rows "Claude" and "OpenAI" are present.
  - `changing group-by collapses the open row`: expand Priya, switch to Feature, then switch back to User → Priya `aria-expanded="false"`.
  - `provider tile toggles the filter`: click `button` named /OpenAI/ with `aria-pressed` → the last `getAiUsage` call has `provider: ['openai']`.
  - `provider filter on dims the other tile`: `show('/?providers=openai')` → the Claude tile shows "—" and has `opacity-50`.
  - `empty rows show the empty message`: rows `[]`, `calls: 0` → "No AI calls in this period." and no `table`.
- [ ] **Step 2:** `npx vitest run src/components/statistics/AiUsageCard.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Rewrite `AiUsageCard.tsx` as above.
- [ ] **Step 4:** Re-run and `npm run lint`. Expect PASS and no TS errors.
- [ ] **Step 5:** Commit: `git add src/components/statistics/AiUsageCard.tsx src/components/statistics/AiUsageCard.test.tsx && git commit -m "feat(stats): AI usage breakdown by user/provider/feature/model"`

### Task 3: Drop the you-vs-team frame from the tab

**Files:**
- Modify: `src/pages/Statistics.tsx:6,42` and its doc comment
- Modify: `src/pages/Statistics.test.tsx:10-11`
- Delete: `src/components/stats/FramedTab.tsx`, `FramedTab.test.tsx`, `StatsFrame.tsx`, `StatsFrame.test.tsx`, `StatsFrame.trend.test.tsx`

**Interfaces:**
- Consumes: `AiUsageCard` with no props (Task 2).

- [ ] **Step 1: Update `Statistics.test.tsx`.** Drop the `FramedTab` mock. Mock `AiUsageCard` as `() => <p>ai tab</p>`. Add `it('?tab=ai-usage opens AI usage')` → `getByText('ai tab')`.
- [ ] **Step 2:** `npx vitest run src/pages/Statistics.test.tsx`. Expect FAIL: Statistics still imports the unmocked `FramedTab`, which fetches and renders no "ai tab".
- [ ] **Step 3:** In `Statistics.tsx`, remove the FramedTab import and render `<AiUsageCard />` for `ai-usage`. Delete the five files. `grep -rn "FramedTab\|StatsFrame" src` → no hits.
- [ ] **Step 4:** `npm run lint && npx vitest run`. Expect everything to PASS.
- [ ] **Step 5:** Commit: `git add -A src/pages src/components/stats && git commit -m "refactor(stats): drop you-vs-team frame from AI usage tab"`
