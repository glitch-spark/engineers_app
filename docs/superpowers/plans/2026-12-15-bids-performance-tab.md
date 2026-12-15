# Bids Performance Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the Bids page a fourth tab, Performance, that ranks the owner's own profiles against their bidders in one table, and fix six UX findings across all four tabs.

**Architecture:** `/bids/performance` already returns `bidders` and `selfRows` in one response, so nothing new is fetched. The server adds the performance numbers a self profile lacks (streaks, hit rate, per-100, change, last bid); a new pure SPA module merges the two arrays into one sorted list with a `kind` flag; the existing performance table renders it and moves out of the Bidders tab into its own.

**Tech Stack:** FastAPI + Beanie (backend); Vite + React 18 + TypeScript + Tailwind 3 + SWR (SPA); pytest (`tests_unit/`), vitest + jsdom, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-bids-performance-tab-design.md` (in `engineers_app`)

## Global Constraints

- Bids stay **approved + pending**; pay stays **approved × rate**. No counting rule changes.
- A self profile has **no rate, no approval, no pay**. Those cells render `—`, never `0` or `$0`.
- One money format everywhere: `usd()`, with cents. `dollars()` in the performance table is deleted.
- Row granularity is **one row per own profile**, never one summed "You" row.
- Self row naming: `You · <profile>` when the row's owner is the signed-in user; `<Owner> · <profile>` when an admin views another owner's team; under All owners the existing Owner column carries it and the row reads `<profile>`.
- `MIN_BIDS_FOR_RATE = 100`: below it `per100` is `null`, for self rows exactly as for bidders.
- No new request may be added to the Performance tab.
- A stretched-link `::after` is **not available** in these tables: the sticky first column creates a containing block.
- Project rules: Modern Web Guidance for markup/CSS; shared primitives only; every light class has a `dark:` pair; three states (loading / error / empty) per data view; sentence case copy; motion 150–300 ms honouring `prefers-reduced-motion`.
- 4 GB dev box shared with a production database: run only the test files a change touches. Never the whole suite. Never `tests/` in the backend (it needs `MONGODB_URI_TEST`, which must not be set).
- Commits: single-line conventional subject, no `Co-Authored-By`, no "Generated with" line.

## Review Focus

1. **A profile created mid-period** must not be scored on days it could not bid — `weekdays` counts from the account's `createdAt`, as for bidders. Test in Task 1.
2. **A self profile with fewer than 100 bids** must show `—` for per-100, not a noisy ratio. Test in Task 1.
3. **An admin under All owners** must not see "You" on anyone's row, including their own team's. Test in Task 3.
4. **A period where the owner placed no self bids** must show the bidders ranked alone, with no empty self block and no crash on an absent `selfRows`. Test in Task 4.
5. **An old `?lens=performance` link** must open the Bidders tab on the Week table with the dead key stripped, not the new tab. Test in Task 5.

---

## File structure

| File | Responsibility |
|---|---|
| `engineers_backend/app/routers/bids.py` | `_self_rows`: add performance numbers per profile |
| `engineers_app/src/api/endpoints.ts` | `SelfBidProfileRow` gains the new optional fields; `BidsSection` gains `'performance'` |
| `engineers_app/src/lib/perfRows.ts` | **new** — merge `bidders` + `selfRows` into `PerfRow[]`, pure |
| `engineers_app/src/components/bidders/PerformanceTable.tsx` | renamed from `BiddersPerformanceTable.tsx`, takes `PerfRow[]` |
| `engineers_app/src/components/bidders/PerformanceTab.tsx` | **new** — the tab body: comparison card + table + states |
| `engineers_app/src/components/bidders/BiddersOverview.tsx` | loses the lens switch and the performance branch |
| `engineers_app/src/components/bidders/BiddersWeekTable.tsx`, `HistoryTab.tsx` | row-click removal |
| `engineers_app/src/components/bidders/PayTab.tsx` | week block becomes a table |
| `engineers_app/src/components/bidders/MyBidsTab.tsx` | the profile-name note |
| `engineers_app/src/lib/bidsUrl.ts` | `'performance'` section; `lens*` deleted |
| `engineers_app/src/pages/Bidders.tsx` | fourth tab, routing the new body |

---

## Task 1: Server — self rows gain performance numbers

**Files:**
- Modify: `engineers_backend/app/routers/bids.py` (`_self_rows`, around the `profiles = sorted(...)` block)
- Test: `engineers_backend/tests_unit/test_self_rows_performance.py` (create)

**Interfaces:**
- Consumes: `streaks(counts, first, last, today)`, `_ratio(a, b, places)`, `MIN_BIDS_FOR_RATE`, `day_strip` from `app.bids.performance`.
- Produces: each dict in a `SelfBidRow["profiles"]` list gains `longestStreak`, `currentStreak`, `hitDays`, `weekdays` (ints), `hitRate` (float|None), `per100` (float|None), `change` (float|None), `lastBidAt` (ISO string|None). `region` and the existing keys are unchanged.

- [ ] **Step 1: Write the failing tests**

```python
def test_self_profile_gets_streaks_and_hit_rate():
    # 3 weekdays at 50+, 2 below, over a 5-weekday period
    row = _self_profile_row(counts={...}, first=date(2026, 11, 2), end=date(2026, 11, 6), today=date(2026, 11, 9))
    assert row["hitDays"] == 3
    assert row["weekdays"] == 5
    assert row["hitRate"] == 0.6

def test_per_100_is_none_under_the_minimum():
    # 99 bids, 4 interviews: too noisy to rate
    assert _self_profile_row(total=99, interviews=4)["per100"] is None
    assert _self_profile_row(total=100, interviews=4)["per100"] == 4.0

def test_a_profile_created_mid_period_counts_only_its_own_days():
    # period Mon..Fri, account created Wednesday: 3 weekdays, not 5
    assert _self_profile_row(created=date(2026, 11, 4), first=date(2026, 11, 2), end=date(2026, 11, 6))["weekdays"] == 3
```

Expose whatever seam the implementer needs to call the per-profile computation directly (a module-level helper in `app/routers/bids.py`, called by `_self_rows`); the route stays async, the helper does not.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd engineers_backend && .venv/bin/python -m pytest tests_unit/test_self_rows_performance.py -v`
Expected: FAIL — the helper does not exist.

- [ ] **Step 3: Implement the per-profile computation in `_self_rows`**

For each profile id in `by_profile`, build its own `{date: n}` slice from the `counts` dict `_self_rows` already holds, then call `streaks` and `_ratio` exactly as the bidder builder at `app/bids/performance.py:255-281` does. `first` is `max(period start, account createdAt local day, records start)`; `end_day` is the period end. `change` needs the same profile's total over the previous period — reuse the window helper the bidder path uses rather than inventing one.

- [ ] **Step 4: Run them and watch them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Check nothing else regressed**

Run: `cd engineers_backend && .venv/bin/python -m pytest tests_unit/test_bids_week.py -q`
Expected: the two known pre-existing timezone failures (`test_pay_week_for_a_saturday`, `test_pay_week_across_dst`) and no others. They fail from local `.env` settings, not from this change.

- [ ] **Step 6: Commit**

```bash
git add app/routers/bids.py tests_unit/test_self_rows_performance.py
git commit -m "feat(bids): performance numbers on self profile rows"
```

---

## Task 2: SPA types

**Files:**
- Modify: `engineers_app/src/api/endpoints.ts` (`SelfBidProfileRow`), `engineers_app/src/lib/bidsUrl.ts` (`BidsSection`)

**Interfaces:**
- Consumes: Task 1's field names, exactly.
- Produces: `SelfBidProfileRow` with every new field **optional** (`longestStreak?`, `currentStreak?`, `hitDays?`, `weekdays?`, `hitRate?: number | null`, `per100?: number | null`, `change?: number | null`, `lastBidAt?: string | null`); `BidsSection = 'bidders' | 'mine' | 'performance' | 'pay'`.

- [ ] **Step 1: Add the fields and the section value, each with the one-line comment the file's style uses ("Missing from an older server").**

- [ ] **Step 2: Typecheck**

Run: `cd engineers_app && npm run lint`
Expected: errors only in `sectionFromUrl` / `sectionPatch` / `TABS`, which Task 5 fixes. Note them and move on — do **not** fix them here.

- [ ] **Step 3: Commit**

```bash
git add src/api/endpoints.ts src/lib/bidsUrl.ts
git commit -m "feat(bids): types for self performance rows and the performance section"
```

---

## Task 3: `perfRows` — merge the two arrays

**Files:**
- Create: `engineers_app/src/lib/perfRows.ts`
- Test: `engineers_app/tests/perfRows.test.mjs` (`node --test`, no DOM)

**Interfaces:**
- Consumes: `BidPerformance`, `BidPerformanceRow`, `SelfBidProfileRow` from `src/api/endpoints`.
- Produces:

```ts
export type PerfKind = 'bidder' | 'self';
export type PerfRow = {
  kind: PerfKind;
  key: string;              // bidder id, or `self:${accountId}`
  name: string;             // the Who cell's text, naming rule below
  profileId: string | null;
  bids: number;
  hitRate: number | null; hitDays: number; weekdays: number;
  interviews: number | null; per100: number | null;
  change: number | null;
  approvalRate: number | null; approved: number; reviewed: number;   // self: null / 0 / 0
  costPerInterview: number | null;                                    // self: null
  lastBidAt: string | null;
  ownerName: string | null;
  bidder: BidPerformanceRow | null;  // null for a self row; the table needs it for status and the ⋯ menu
};
export function perfRows(data: BidPerformance, viewerId: string | undefined, allOwners: boolean): PerfRow[];
```

- [ ] **Step 1: Write the failing tests**

```js
test('a bidder row keeps its name and money numbers', …)
test('a self row is one row per profile, with no approval or cost', () => {
  // approvalRate === null, costPerInterview === null, kind === 'self'
})
test('a self row of the viewer reads "You · Alpha"', …)
test('a self row of another owner reads "Pedro · Alpha"', …)
test('under all owners a self row reads just "Alpha"', …)   // Review Focus 3
test('a response with no selfRows returns the bidders alone', …)  // Review Focus 4
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd engineers_app && node --test tests/perfRows.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `perfRows`**

Pure; no sorting (the table sorts). `key` must be unique across kinds — hence the `self:` prefix.

- [ ] **Step 4: Run them and watch them pass**

- [ ] **Step 5: Commit**

```bash
git add src/lib/perfRows.ts tests/perfRows.test.mjs
git commit -m "feat(bids): merge bidder and self rows for the performance table"
```

---

## Task 4: The Performance table and tab body

**Files:**
- Rename + modify: `engineers_app/src/components/bidders/BiddersPerformanceTable.tsx` → `PerformanceTable.tsx`
- Create: `engineers_app/src/components/bidders/PerformanceTab.tsx`
- Test: `engineers_app/src/components/bidders/PerformanceTable.test.tsx` (adapt the existing `BiddersPerformanceTable.test.tsx`), `PerformanceTab.test.tsx`

**Interfaces:**
- Consumes: `perfRows`, `PerfRow` (Task 3); `BiddersBand` and the `/bids/insights` SWR call, moved verbatim out of `BiddersOverview`.
- Produces: `<PerformanceTab data … request … error … onOpenBidder onOpenProfile renderStatus renderActions />`, rendered by Task 5.

- [ ] **Step 1: Write the failing tests**

```tsx
it('ranks a self row among the bidders by the sorted column', …)
it('renders an em dash, not a zero, for a self row’s approval and cost', () => {
  // the cells read '—'; expect(screen.queryByText('$0')).toBeNull()
})
it('gives a self row no actions menu', …)
it('opens the profile from a self row and the bidder from a bidder row', …)
it('labels the total "Total · bidders + your profiles" only when a self row is present', …)
it('keeps approval and cost in the total to bidders only, and says so', …)
it('shows the bidders alone when the period has no self bids', …)   // Review Focus 4
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd engineers_app && npx vitest run src/components/bidders/PerformanceTable.test.tsx`

- [ ] **Step 3: Implement**

`PerformanceTable` takes `rows: PerfRow[]` and keeps the existing columns, sort behaviour and sticky edge. The first header reads `Who`. `dollars()` is deleted; money uses `usd()` from `src/lib/money`. A self row renders an empty actions cell. `PerformanceTab` carries the three states (`LoadingState` / `ErrorState` with Retry / `EmptyState`) and the comparison card folded to one line, exactly as `BiddersOverview` does today.

- [ ] **Step 4: Run them and watch them pass**

- [ ] **Step 5: Commit**

```bash
git add src/components/bidders/PerformanceTable.tsx src/components/bidders/PerformanceTab.tsx src/components/bidders/PerformanceTable.test.tsx src/components/bidders/PerformanceTab.test.tsx
git rm src/components/bidders/BiddersPerformanceTable.tsx src/components/bidders/BiddersPerformanceTable.test.tsx
git commit -m "feat(bids): one performance table ranking bidders and own profiles"
```

---

## Task 5: The fourth tab, and the lens retires

**Files:**
- Modify: `engineers_app/src/pages/Bidders.tsx` (`TABS`, the body routing, the `lens` props), `engineers_app/src/lib/bidsUrl.ts` (delete `lensFromUrl`, `lensPatch`, `BidsLens`; add `lens: null` to `sectionPatch`), `engineers_app/src/lib/bidderFilters.ts` (`lens` joins `BIDDER_CLEAR_KEYS`), `engineers_app/src/components/bidders/BiddersOverview.tsx` (delete the `View` switch, the `lens` props and the performance branch)
- Test: `engineers_app/src/lib/bidsUrl.test.ts`, `engineers_app/src/pages/Bidders.test.tsx`

**Interfaces:**
- Consumes: `PerformanceTab` (Task 4).
- Produces: `TABS` of four, in order `bidders`, `mine`, `performance`, `pay`.

- [ ] **Step 1: Write the failing tests**

```ts
it('offers four tabs in order', …)
it('an old ?lens=performance link opens the Bidders tab and drops the key', …)   // Review Focus 5
it('a tab change drops lens with the other tab-only keys', …)
```

- [ ] **Step 2: Run them and watch them fail**

- [ ] **Step 3: Implement**

`section=performance` renders `PerformanceTab`; the Bidders tab renders `BiddersOverview` with no lens. The filter bar's `section` prop already drives which filters show — Location stays on `mine` only.

- [ ] **Step 4: Run the page and URL tests**

Run: `cd engineers_app && npx vitest run src/pages/Bidders.test.tsx src/lib/bidsUrl.test.ts`

- [ ] **Step 5: `npm run lint` must exit 0** — this is the task that closes Task 2's deliberate red.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(bids): promote Performance to a top-level tab"
```

---

## Task 6: UX fixes 1, 4 — row clicks and money format

**Files:**
- Modify: `engineers_app/src/components/bidders/BiddersWeekTable.tsx:140-141`, `HistoryTab.tsx:48`, and the ⋯ cell's `stopPropagation` in each
- Test: the existing `BiddersWeekTable.test.tsx`, `HistoryTab` coverage

**Interfaces:**
- Consumes: nothing. Produces: nothing new.

- [ ] **Step 1: Write the failing tests**

```tsx
it('does not open a bidder when the row is clicked away from the name', …)
it('opens the bidder from the name button', …)   // must still pass
```

- [ ] **Step 2: Run them and watch the first fail**

- [ ] **Step 3: Remove the `onClick` and `cursor-pointer` from each `<tr>`, and the now-pointless `stopPropagation` from the actions cell.** The name `<button>` is the only way in. Money: `usd()` everywhere Task 4 did not already reach.

- [ ] **Step 4: Run them and watch them pass**

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "fix(bids): the row is not a button; one money format"
```

---

## Task 7: UX fixes 2, 3, 5, 6 — scroll region, hover meaning, Pay table, My bids note

**Files:**
- Modify: `engineers_app/src/components/bidders/PerformanceTable.tsx` and `BiddersWeekTable.tsx` (scroller `role="region"` + `aria-label` + `tabIndex={0}`), `PerformanceTable.tsx` (per-100 legend in text), `PayTab.tsx` (week block → table), `MyBidsTab.tsx` (profile-name note)
- Test: `PayTab.test.tsx`, `MyBidsTab.test.tsx`, `PerformanceTable.test.tsx`

**Interfaces:** none new.

- [ ] **Step 1: Write the failing tests**

```tsx
it('the wide table is a labelled region a keyboard can scroll', …)
it('states the platform average in text, not only in a title', …)
it('lists pay as a table with Bidder, Approved, Rate and Pay, totalled in a tfoot', …)
it('says how to open a profile when the period is not a single pay week', () => {
  // the note shows in a month; it does not show in a single pay week
})
```

- [ ] **Step 2: Run them and watch them fail**

- [ ] **Step 3: Implement.** The Pay table keeps the pending warning as a row under its bidder and keeps `Copy pay summary` working on the same data (`payCopyText` is untouched).

- [ ] **Step 4: Run them and watch them pass**

Run: `cd engineers_app && npx vitest run src/components/bidders/PayTab.test.tsx src/components/bidders/MyBidsTab.test.tsx src/components/bidders/PerformanceTable.test.tsx`

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "fix(bids): scrollable table regions, visible comparisons, a pay table, a my-bids note"
```

---

## Task 8: Close out

- [ ] **Step 1:** `cd engineers_app && npx vitest run src/components/bidders src/lib src/pages/Bidders.test.tsx` — green but for the known pre-existing `NeedsAttention.test.tsx` (`localStorage.clear is not a function`, fails on a clean tree too).
- [ ] **Step 2:** `npm run test:node` — green but for the known pre-existing `jobsChips` failure.
- [ ] **Step 3:** `npm run lint` — exit 0. `npm run build` — exit 0.
- [ ] **Step 4:** Write the manual browser checklist (1440 light, 1440 dark, 390 wide, slow network, failing request, keyboard only) for the human. Do not attempt it and do not claim it was done.
- [ ] **Step 5:** Commit any test-only fixes.

---

## Self-review notes

- **Spec coverage:** §1 tabs → Task 5; §2 merged row → Task 3; §3 server numbers → Task 1; §4 table → Task 4; §5 fixes 1,4 → Task 6, fixes 2,3,5,6 → Task 7; §6 first load → Task 5's old-link test.
- **Review Focus:** 1 and 2 → Task 1; 3 → Task 3; 4 → Tasks 3 and 4; 5 → Task 5. All five owned.
- **Proportion:** the plan is shorter than the spec, and carries no function bodies.
