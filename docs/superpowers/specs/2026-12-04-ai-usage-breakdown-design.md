# Statistics → AI usage: one breakdown table (design)

## Why
The AI usage tab is hard to read. Per-user totals and the per-provider (Claude vs OpenAI) split aren't visible at a glance. A user's spend is spread across many user × feature × model rows, and the provider split only appears in a chart toggle. Two sections (you-vs-team frame and the admin report) repeat each other.

## Goals
- See each user's total, split into Claude $ and OpenAI $, in one row.
- See the overall Claude vs OpenAI split at the top.
- Drill into a row to see what it's made of (user → feature + provider + model).
- Group by User / Provider / Feature / Model.

## Non-goals / anti-goals
- No charts (user call). The trend chart and the stacked bar chart are removed.
- No backend / API change.
- No new filters beyond what the filter bar already has.

## Approach (picked)
**Frontend-only rewrite of `AiUsageCard`**, aggregating `GET /ai-usage` `rows` (user × feature × model, each carrying `provider`) on the client.
- Rejected: new backend grouped endpoint. Rows are already small (≤ users × features × models), so client aggregation is cheap and needs no API version change.
- Rejected: keeping the you-vs-team frame alongside. It repeats the table, and its trend chart is out of scope.

## Design (matches approved prototype `.superpowers/brainstorm/…/ai-usage-layout.html`)
1. **Tiles**: Total cost (calls, avg/call) · Claude card · OpenAI card (cost, % of spend, calls, thin share meter) · Top spender. A provider card toggles the existing `providers` URL filter (one click to filter, second click to clear).
   - Card totals come from the same response as the table. With a provider filter on, the other card is dimmed and shows "—". *My call:* this avoids a second request.
2. **Group-by segmented control**: User (default) / Provider / Feature / Model.
3. **Table** (sorted by total desc): name · Claude $ · OpenAI $ · Total · share bar (Claude/OpenAI coloured, scaled to the largest row) + % · Calls · Avg/call. Pivot columns are hidden when grouped by Provider or a provider filter is on.
4. **Row expand** (chevron button, `aria-expanded`): sub-table by secondary dimension: User → Feature, others → User. Columns: name · provider tag (Claude/OpenAI/Both) · models · calls · cost · % of row.
5. **Total row** at the bottom. The estimated/unpriced footnotes stay.
6. **Remove** `FramedTab` and `StatsFrame` from the AI usage tab (their only use). That drops the you-vs-team headline, the "expensive model" tip and the admin teammate picker. The backend `/stats/ai-usage` route stays for now (unused) and can be deleted separately.
7. Keep the existing `StatsFilterBar` (period, users, features, providers, models), loading, error and empty states.

## Left to the builder
- Exact Tailwind classes (reuse `panel`, `table-wrap`, `Segmented`, `Tile`).
- Provider colours: reuse the existing categorical palette slots (blue/orange) for light and dark.
- Tests: update `AiUsageCard.test.tsx` and `Statistics.test.tsx`, and delete the `FramedTab` tests.
