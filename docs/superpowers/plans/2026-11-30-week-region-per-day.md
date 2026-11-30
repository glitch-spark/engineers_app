# Week plan: self bids by location per day — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The week editor's location boxes take bids per day (the admin grid's unit); one-location people get no boxes; an admin total change keeps a fully assigned split fully assigned.

**Architecture:** Storage stays weekly (`goal.bidsSelfUs/Eu/Latam`). The app converts per day ↔ week with two pure helpers in `src/lib/teamGrid.ts` beside `bidsPlan`. The server's team save (`put_team_week`) scales a fully assigned split to a new total.

**Tech Stack:** React + TS + Vitest (`engineers_app`); FastAPI + pytest (`engineers_backend`).

**Spec:** `engineers_app/docs/superpowers/specs/2026-11-30-week-region-split-per-day-design.md`

## Global Constraints

- No change to stored fields, API shapes, or `plan_auto.day_targets`.
- Per-day `D` = `bidsPlan({goal, satGoal}, 'bidsSelf').daily` (what the admin grid shows).
- Week amount for a location typed `d` per day: `round(T * d / D)`; when the typed per-day amounts sum exactly to `D`, the last typed location (in `SELF_REGIONS` order) gets `T - others`.
- Copy: box label `US / day`; aria `Self bids US per day`; week line `Week: US 1,100 · other 0`; over `N / day more than the daily total`; under (all profiles in US/EU/LATAM) `N / day not in any region: <labels> targets will add up to less than the total`; under otherwise `Other / no region: N / day`; one location `All D / day count as US`.
- Branches `feat/week-region-per-day` (both repos, already created, no upstream). Single-line commits, no co-author.

## Review Focus

- `D = 0` (no self total): no boxes, no division by zero. (Task 1 test.)
- Half-way rounding (`T*d/D` ending .5): the week value must round-trip to the same per-day value it was typed from, for 37 of 200 with T 1,100 / Sat 100. (Task 1 test.)
- Even-split week (no `satGoal`): per day = `ceil(T/6)`; conversion still round-trips. (Task 1 test.)
- One-location person whose week already has a partial split saved (e.g. US 200 of 1,100): saving writes US = T. (Task 2 test.)
- Admin view (`mode='admin'`) shows per-day values read-only and never rewrites the split. (Task 2 test.)

---

### Task 1: Per-day ↔ week helpers (app)

**Files:**
- Modify: `engineers_app/src/lib/teamGrid.ts` (after `withBids`)
- Test: `engineers_app/src/lib/teamGrid.test.ts`

**Interfaces:**
- Produces: `regionPerDay(week: number, plan: HasBids): number` — the location's Mon–Fri day target as the server computes it: with `satGoal.bidsSelf` null → `ceil(week / 6)`; else `satR = round(week * sat / T)` (0 when `T` is 0), `ceil(max(week - min(satR, week), 0) / 5)`.
- Produces: `regionWeeks(perDay: Partial<Record<SelfRegionField, number>>, plan: HasBids): Record<SelfRegionField, number>` — all three fields; rule from Global Constraints; `D = 0` → all 0.
- Export the `HasBids` type.

- [ ] **Step 1: Failing tests** in `teamGrid.test.ts`:

```ts
const athen = { goal: { bidsSelf: 1100, bidsBidder: 0 }, satGoal: { bidsSelf: 100, bidsBidder: 0 } };
it('per day ↔ week round-trips on the grid's numbers', () => {
  expect(regionWeeks({ bidsSelfUs: 200 }, athen)).toEqual({ bidsSelfUs: 1100, bidsSelfEu: 0, bidsSelfLatam: 0 });
  expect(regionPerDay(1100, athen)).toBe(200);
  expect(regionWeeks({ bidsSelfUs: 100 }, athen).bidsSelfUs).toBe(550);
  expect(regionPerDay(550, athen)).toBe(100);
  expect(regionPerDay(regionWeeks({ bidsSelfUs: 37 }, athen).bidsSelfUs, athen)).toBe(37);
});
it('a split that adds up to the daily total adds up to the week total', () => {
  const w = regionWeeks({ bidsSelfUs: 67, bidsSelfEu: 67, bidsSelfLatam: 66 }, athen);
  expect(w.bidsSelfUs + w.bidsSelfEu + w.bidsSelfLatam).toBe(1100);
});
it('an even-split week and an empty one', () => {
  const even = { goal: { bidsSelf: 1000, bidsBidder: 0 }, satGoal: null };
  expect(regionPerDay(regionWeeks({ bidsSelfUs: 100 }, even).bidsSelfUs, even)).toBe(100);
  expect(regionWeeks({ bidsSelfUs: 5 }, { goal: { bidsSelf: 0, bidsBidder: 0 }, satGoal: null }).bidsSelfUs).toBe(0);
});
```

- [ ] **Step 2: Run, expect FAIL** (`regionWeeks is not a function`): `cd engineers_app && npx vitest run src/lib/teamGrid.test.ts`
- [ ] **Step 3: Implement** both helpers; import `SELF_REGIONS`, `SelfRegionField` from `./reportWeek`.
- [ ] **Step 4: Run, expect PASS** (same command).
- [ ] **Step 5: Commit** `feat(week-plan): per-day <-> week conversion for the self bids location split`

### Task 2: Editor boxes per day; one location, no boxes (app)

**Files:**
- Modify: `engineers_app/src/components/report/WeekPanel.tsx` (region section ~lines 80-90 and 214-245; `save`)
- Test: `engineers_app/src/components/report/WeekPanel.test.tsx` (rewrite the region tests; keep the save-body test)

**Interfaces:**
- Consumes: `regionPerDay`, `regionWeeks`, `bidsPlan`, `HasBids` from Task 1.
- Plan object for the helpers: `{ goal: form.goal, satGoal: form.satGoal }`.

- [ ] **Step 1: Failing tests** (profiles mocked via `api.getDayPlans` as the existing region test does; week `{ bidsSelf: 1100, satGoal: { bidsSelf: 100 } }`):
  - US + EU profiles: inputs labelled `Self bids US per day` / `Self bids EU per day`; typing US 150, EU 50 → no message, `Week: US 825 · EU 275 · other 0`, Save sends `goal` with `bidsSelfUs: 825, bidsSelfEu: 275`.
  - US 250, EU 0 → alert `50 / day more than the daily total`, Save disabled.
  - US 100, EU 50 → status `50 / day not in any region: US + EU targets will add up to less than the total`, Save enabled.
  - US + Canada profiles, US 150 → plain `Other / no region: 50 / day`, no status.
  - Only US profiles, saved week US 200: no `Self bids US per day` input; text `All 200 / day count as US`; Save sends `bidsSelfUs: 1100, bidsSelfEu: 0, bidsSelfLatam: 0`.
  - `mode='admin'`, US + EU person with US 825 / EU 275 saved: shows `150` and `50` read-only, no inputs; Save body's goal has the saved weekly split unchanged.
- [ ] **Step 2: Run, expect FAIL**: `npx vitest run src/components/report/WeekPanel.test.tsx`
- [ ] **Step 3: Implement.** Input value = `regionPerDay(form.goal[field], plan)`; on change rebuild all three weeks with `regionWeeks` from every shown location's current per-day value plus the typed one. Over / left computed per day against `D`. One location = live profile regions size 1 and `onlySplitRegions`: hide inputs, show the line, and in `save` (own mode) set that field to `goal.bidsSelf`, the other two to 0. `splitOver` (Save disabled) uses the per-day sum.
- [ ] **Step 4: Run, expect PASS**; then `npx tsc -b` and `npx vitest run` (whole suite).
- [ ] **Step 5: Commit** spec + plan + code: `feat(week-plan): self bids by location typed per day; one-location people need no split`

### Task 3: Admin total change keeps a full split full (backend)

**Files:**
- Modify: `engineers_backend/app/routers/weekly_plans.py` (`put_team_week`, the `# the person's split no longer fits` block)
- Test: `engineers_backend/tests_unit/test_weekly_plan_team.py` (replace `test_team_save_keeps_split_while_it_fits_the_total`)

**Interfaces:**
- Produces: `scaled_split(split: dict[str, int], old_total: int, new_total: int) -> dict[str, int]` in `app/plan_profiles.py` — floor of `v * new / old` per field, remainder to the biggest field; returns all `SELF_REGIONS` keys.

- [ ] **Step 1: Failing test** `test_team_save_scales_a_full_split_keeps_a_partial_one_and_clears_one_over`:
  - Ana 600 = US 400 + LATAM 200 → admin 650 → `(650, 434, 0, 216)`; → admin 500 → `(500, 334, 0, 166)` (full: scaled down, not cleared).
  - Ben 600 with US 300 (partial) → admin 650 → `(650, 300, 0, 0)`; → admin 200 → `(200, 0, 0, 0)` (over: cleared).
  - Cy 1100 = US 1100 → admin 1200 → US 1200.
- [ ] **Step 2: Run, expect FAIL**: `cd engineers_backend && .venv/bin/pytest tests_unit/test_weekly_plan_team.py -q`
- [ ] **Step 3: Implement** `scaled_split`; in `put_team_week`: when `sum(base splits) == base.bidsSelf > 0` and `row.goal.bidsSelf != base.bidsSelf` → `goal` gets `scaled_split(...)`; else keep today's rules.
- [ ] **Step 4: Run, expect PASS**; then the full unit suite (`.venv/bin/pytest tests_unit -q -p no:warnings --continue-on-collection-errors`): only the known pre-existing failures.
- [ ] **Step 5: Commit** `feat(weekly-plans): an admin total change scales a fully assigned location split`
