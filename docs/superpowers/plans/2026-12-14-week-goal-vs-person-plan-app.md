# Week goal vs person plan — app implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/plans` so the person sees the admin's goal read-only, plans their own week in one table (per-day bid split + to-dos) and tracks it there, while the admin's screen shrinks to three number columns per person.

**Architecture:** The page keeps its router, `WeekStepper`, `planView`, SWR keys and three data states. The person's view becomes three cards — `WeekGoalStrip` (read-only goal + pace), `WeekTable` (per-day plan and done in one row), `WeekTodos` — replacing `WeekGoalCard` and `DayRow`. `SetupGrid` and most of `lib/teamGrid.ts` are replaced by `GoalGrid`, a three-column table. All split arithmetic lives in one pure module, `lib/weekSplit.ts`, tested with `node --test`.

**Tech Stack:** Vite + React 18 + TypeScript, Tailwind 3, SWR, vitest (jsdom per file) and `node --test` for pure modules.

**Spec:** `../engineers_backend/docs/superpowers/specs/2026-12-14-week-goal-vs-person-plan-design.md`

**Depends on:** the backend plan (`dayBids`, `plannedDays`, the shrunk team endpoint). Task 1 can land first; Tasks 2–7 need the API.

## Global Constraints

- CLAUDE.md Rule 1: search Modern Web Guidance before writing markup/CSS/behaviour (`npx -y modern-web-guidance@latest search "<capability>"`), e.g. `"editable table cells"`, `"number input"`, `"responsive table"`. Mention it in the PR when a guide shaped the code.
- CLAUDE.md Rule 2 / `docs/ui-ux-guidelines.md`: shared primitives only (`Button` with `busy`, `SidePanel`, `Modal`, `EmptyState`, `ErrorState`, `SkeletonTable`, `useAsyncAction`, `useConfirmDialog`, `notify`, the `btn*` / `input` / `panel` / `table-wrap` / `badge-*` classes). No hand-rolled input or button classes.
- Colours: zinc neutrals, sky accent; emerald / amber / red for status only; every light class has a `dark:` pair. **No violet or cyan** (the current group stripes go).
- Copy, sentence case, one name per thing: **daily update** (never follow-up / standup / log), **to-dos** (never goals / items), **the week's goal** (the admin's numbers), **my plan** (the person's). Busy labels: "Saving…".
- Every data view keeps loading / error (`ErrorState` + Retry) / empty states and `keepPreviousData` + `useDataFor`.
- Numbers right-aligned, `tabular-nums`; at 390 px nothing scrolls sideways outside `table-wrap`.
- **Never recompute a per-day bid target in the app.** Render `week.days[].goal` as the server sends it. Python's `round()` is half-to-even and `Math.round()` is half-up, so a local copy of the region rescale would disagree with the server on an exact half.
- Commands: `npm run lint` (`tsc -b --noEmit`), `npx vitest run <files>`, `npm run test:node`. Run only the files a task touches.
- Reference prototype (sample data, not code to copy): `../prototypes/plans-goal-vs-plan.html`.

## Review Focus

1. A split that does not add up — under or over the goal — must render the chip and still save; only the server's own guards refuse anything (Task 2, Task 4).
2. A day whose daily update is posted must render its planned number as text, never as an editable input (Task 4).
3. A person with no goal at all (0 / no plan) must still get a usable week table and to-dos, not an empty state over the whole page (Task 4).
4. A failed goal save in the admin grid must keep every typed number on screen and name the people whose rows failed (Task 6).
5. Viewing a teammate (`?user=`) must render everything read-only: no inputs, no "Split evenly", no "Write update" (Task 4, Task 5).

---

### Task 1: API types

**Files:**
- Modify: `src/api/endpoints.ts:718-812`

**Interfaces:**
- Produces: `WeekPlan.dayBids: Record<string, number>`; `WeekPlanInput.dayBids?: Record<string, number>` (absent = keep stored); `TeamWeekUser` loses `routines`, `weeklyGoals`, `plansOwnWeek` and gains `plannedDays: number`; `TeamWeekRowIn` becomes `{ userId, goal: TeamGoal, satGoal?: SatGoal | null }` (`TeamGoal` keeps `bidsSelf`, `bidsBidder`, `interviewsSelf`; `exists` and `removedIds` go with the server's staleness guard, and `satGoal` is sent only when edited). `WeekPlan.plansOwnWeek` is marked `@deprecated` and left in place for one release.

- [ ] **Step 1: Edit the types, then prove the app no longer compiles against the old shape**

Run: `npm run lint`
Expected: FAIL, listing every reader of the removed fields — `SetupGrid.tsx`, `WeekPanel.tsx`, `WeekGoalCard.tsx`, `lib/teamGrid.ts`, `Report.tsx`. That list is the work of Tasks 2–7.

- [ ] **Step 2: Commit the types alone**

```bash
git add src/api/endpoints.ts
git commit -m "feat(plans): API types for the week goal and the person's day split"
```

---

### Task 2: the split arithmetic, in one pure module

**Files:**
- Create: `src/lib/weekSplit.ts`
- Test: `tests/weekSplit.test.mjs` (create; `node --test` imports the `.ts` directly, as `tests/payWeekDays.test.mjs` does)

**Interfaces:**
- Produces, all pure:
  - `weekDates(weekStart: string): string[]` — the six Mon–Sat ISO dates.
  - `plannedTotals(dayBids: Record<string, number>, weekStart: string): { weekday: number; saturday: number }`
  - `goalTotals(goal: Counts, satGoal?: SatGoal | null): { weekday: number; saturday: number; week: number; evenSat: boolean }` — `satGoal == null` still means the even Mon–Sat split, so `saturday = satGoal?.bidsSelf ?? Math.ceil(goal.bidsSelf / 6)` with `evenSat: true`, and `weekday = goal.bidsSelf − saturday`. A `null` Saturday must never be read as 0, which would silently move every untouched person from `total / 6` to `total / 5`.
  - `effectiveTargets(week: WeekPlan): Record<string, number>` — per date, the frozen target of a posted day (`week.days[].goal.bidsSelf` where `submitted`), else its `dayBids` entry, else its even share. **Every total below is computed from this**, not from stored `dayBids`, so a posted day's row and the footer agree.
  - `leftToPlan(week): { weekday: number; saturday: number }` — positive = left to plan, negative = over the goal, counted from `effectiveTargets`. Two counters, never one.
  - `evenSplit(goal, satGoal, weekStart): Record<string, number>` — Mon–Fri share the weekday total (the remainder on Friday), Saturday gets its own total.
  - `paceShare(dayBids, goal, satGoal, weekStart, today): number` — the share of the *planned* week due by the end of `today` (0 when nothing is planned, so the caller falls back to elapsed days ÷ 6).

- [ ] **Step 1: Write the failing tests**

```js
// tests/weekSplit.test.mjs — week of Mon 2026-12-14
test('left to plan counts Mon-Fri and Saturday apart', () => {
  const left = leftToPlan({ '2026-12-14': 250, '2026-12-19': 200 }, { bidsSelf: 1200 }, { bidsSelf: 200 }, WEEK);
  assert.deepEqual(left, { weekday: 750, saturday: 0 });
});
test('a split over the goal reports a negative', () => { /* weekday: -100 */ });
test('a null Saturday share reads as the even Mon-Sat split, not 0', () => {
  const t = goalTotals({ bidsSelf: 1200 }, null);
  assert.deepEqual([t.saturday, t.weekday, t.evenSat], [200, 1000, true]);
});
test('a posted day counts its frozen target, not the stored split', () => {
  // day 0 submitted with goal.bidsSelf 300 while dayBids says 250
  assert.equal(effectiveTargets(weekWithPostedMonday)['2026-12-14'], 300);
});
test('an even split gives the remainder to Friday', () => {
  assert.deepEqual(evenSplit({ bidsSelf: 1002 }, { bidsSelf: 200 }, WEEK)['2026-12-18'], 164); // 160*4 + 164 = 802
});
test('an even split puts the Saturday total on Saturday', () => { /* '2026-12-19': 200 */ });
test('with no Saturday share the whole total spreads Mon-Fri', () => { /* saturday: 0 */ });
test('pace is the planned share due by tonight', () => {
  // plan 250/250/200/150/150/200; today Wed -> 700/1200
  assert.equal(Math.round(paceShare(plan, goal, sat, WEEK, '2026-12-16') * 100), 58);
});
test('pace is 0 when nothing is planned', () => { assert.equal(paceShare({}, goal, sat, WEEK, '2026-12-16'), 0); });
test('week dates are the six working days', () => { assert.equal(weekDates(WEEK).length, 6); });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/weekSplit.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/lib/weekSplit.ts`**

Reuse `addDays` / `dateParam` from `src/lib/reportWeek.ts` rather than new date maths.

- [ ] **Step 4: Run them to verify they pass**

Run: `node --test tests/weekSplit.test.mjs && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/weekSplit.ts tests/weekSplit.test.mjs
git commit -m "feat(plans): week split arithmetic (left to plan, even split, pace)"
```

---

### Task 3: the goal strip

**Files:**
- Create: `src/components/report/WeekGoalStrip.tsx`
- Test: `src/components/report/WeekGoalStrip.test.tsx` (create, `// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: `weekSplit.goalTotals`, `weekSplit.paceShare` (Task 2); `WeekPlan` (Task 1).
- Produces: `<WeekGoalStrip week={WeekPlan} today={string} />` — a `panel` card: heading "The week's goal", a `badge-neutral` lock chip "Set by admin", then one progress row per metric (Bids, Interviews) with `role="progressbar"`, `aria-valuenow`/`aria-valuemax`/`aria-valuetext`, the sub-line `"<weekday> Mon–Fri + <saturday> Saturday"`, and a verdict of `Done` / `On pace` / `N behind` / `N to go`. No goal at all → one line, "No goal for this week yet. Your admin sets the week's bids and interviews."

- [ ] **Step 1: Write the failing tests**

```tsx
it('shows the Mon-Fri and Saturday parts of the bid goal', () => { /* "1,000 Mon–Fri + 200 Saturday" */ });
it('says how far behind the week is against the planned pace', () => { /* "230 behind" */ });
it('says on pace when done is at or past tonight\'s share', () => { /* "On pace" */ });
it('tells the person there is no goal yet when every number is 0', () => { /* the no-goal line, no progressbar */ });
it('labels the progress bars for screen readers', () => { /* aria-valuetext "570 of 1,200" */ });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/components/report/WeekGoalStrip.test.tsx`
Expected: FAIL — component missing.

- [ ] **Step 3: Implement the component**

- [ ] **Step 4: Run them to verify they pass**

Run: `npx vitest run src/components/report/WeekGoalStrip.test.tsx && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/report/WeekGoalStrip.tsx src/components/report/WeekGoalStrip.test.tsx
git commit -m "feat(plans): the week's goal strip, read-only for the person"
```

---

### Task 4: the week table (plan + track in one row)

**Files:**
- Create: `src/components/report/WeekTable.tsx`
- Test: `src/components/report/WeekTable.test.tsx` (create, jsdom)

**Interfaces:**
- Consumes: `weekSplit.leftToPlan`, `weekSplit.evenSplit`, `weekSplit.weekDates` (Task 2).
- Produces: `<WeekTable week={WeekPlan} days={DayPlan[]} today={string} readOnly={boolean} onSaveSplit={(dayBids: Record<string, number>) => Promise<void>} onOpenDay={(date: string) => void} />`
  - Columns: `Day | Bids planned | Bids done | Interviews | To-dos | Daily update`, inside `table-wrap`; a phone list below `md:` instead of sideways scroll.
  - A posted day (`submitted`) renders its planned number as text with a "posted" hint; every other day renders a number `input` (no spinner arrows) that is disabled when `readOnly`.
  - Today's row is tinted (`bg-sky-50/60 dark:bg-sky-950/30`) and holds the primary "Write update" / "Edit update" button, which calls `onOpenDay(today)`.
  - Footer: the planned total plus `badge-success` "Mon–Fri bids all planned" / `badge-warning` "N Mon–Fri bids left to plan" / `badge-danger` + `role="alert"` "N Mon–Fri bids over the goal", the same pair for Saturday, and a "Split evenly" button (hidden when `readOnly`).
  - The split saves through `useAsyncAction(onSaveSplit)` on blur of a changed input and on "Split evenly": the control is disabled with a `Spinner` beside it while saving, reverts and shows `notify.error` on failure.

- [ ] **Step 1: Write the failing tests**

```tsx
it('renders a posted day as text, not an input', () => { /* queryByLabelText('Bids planned for Mon, Dec 14') is null */ });
it('lets the person type a target for an unposted day', () => { /* input present, blur calls onSaveSplit */ });
it('says how many Mon-Fri bids are left to plan', () => { /* "750 Mon–Fri bids left to plan" */ });
it('warns, with an alert, when the split is over the goal', () => { /* role=alert, "100 Mon–Fri bids over the goal" */ });
it('keeps Saturday on its own counter', () => { /* "Saturday bids all planned" */ });
it('splits evenly on request', () => { /* onSaveSplit called with the even map */ });
it('puts the daily update button on today only', () => { /* one button, in today\'s row */ });
it('renders nothing editable when read-only', () => { /* no inputs, no Split evenly, no update button */ });
it('still renders every day when there is no goal', () => { /* 6 rows, inputs enabled */ });
it('shows a spinner and blocks a second save while saving', () => { /* aria-busy, one call */ });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/components/report/WeekTable.test.tsx`
Expected: FAIL — component missing.

- [ ] **Step 3: Implement the component**

Search Modern Web Guidance for `"responsive table"` and `"number input"` first; keep the scroll region pattern already used by `WeekGoalCard`'s `RoutineGrid` (`role="region"`, `aria-label`, `tabIndex={0}`).

- [ ] **Step 4: Run them to verify they pass**

Run: `npx vitest run src/components/report/WeekTable.test.tsx && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/report/WeekTable.tsx src/components/report/WeekTable.test.tsx
git commit -m "feat(plans): one week table to plan the days and track them"
```

---

### Task 5: the person's page and panel

**Files:**
- Modify: `src/pages/Report.tsx`
- Create: `src/components/report/WeekTodos.tsx` (the two to-do lists + recap, lifted out of `WeekGoalCard`)
- Modify: `src/components/report/WeekPanel.tsx` → the to-dos panel (items + recap editable; the goal numbers a read-only line; the region split kept)
- Delete: `src/components/report/WeekGoalCard.tsx`, `WeekGoalCard.test.tsx`, `DayRow.tsx`, `GoalDone.tsx`, `OwnItemsCell.tsx` (check `GoalDone`'s other callers with grep first — `TeamTable` uses it, so keep it if so)
- Test: `src/pages/Report.test.tsx` (extend), `src/components/report/WeekPanel.test.tsx` (trim)

**Interfaces:**
- Consumes: `WeekGoalStrip` (Task 3), `WeekTable` (Task 4), `weekSplit` (Task 2).
- Produces: the person's view renders, in order, `WeekGoalStrip`, `WeekTable`, `WeekTodos`; `Report.tsx` passes `onSaveSplit = (dayBids) => api.putWeekPlan(week, { ...unchanged lists, dayBids })` and revalidates both SWR keys on success. `WeekPanel` keeps its name and props but drops `mode="admin"` item editing, `lockedFor`, `targetEditable`, `adminPlans`, `ownItems` and every "Planned by your admin" string.

- [ ] **Step 1: Write the failing tests**

```tsx
// Report.test.tsx
it('shows the goal, the week table and the to-dos for a person', () => { /* three headings */ });
it('saves a changed day target through the week plan endpoint', () => { /* putWeekPlan called with dayBids */ });
it('keeps a teammate\'s board read-only', () => { /* ?user=other: no inputs */ });
it('shows the error state with Retry when the week fails to load', () => { /* unchanged behaviour, still true */ });
// WeekPanel.test.tsx
it('lets a person edit every to-do', () => { /* no lock icon, every row editable */ });
it('shows the goal numbers as text', () => { /* no number inputs for bids / interviews */ });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/pages/Report.test.tsx src/components/report/WeekPanel.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire the page and shrink the panel, then delete the dead components**

Run `grep -rn "WeekGoalCard\|DayRow\|OwnItemsCell\|GoalDone" src/` after deleting and fix every remaining import.

- [ ] **Step 4: Run the page and panel tests**

Run: `npx vitest run src/pages/Report.test.tsx src/components/report/WeekPanel.test.tsx src/components/report/PlanItemsEditor.test.tsx && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src/pages/Report.tsx src/components/report
git commit -m "feat(plans): the person's page is goal, week table, to-dos"
```

---

### Task 6: the admin's goal grid

**Files:**
- Create: `src/components/report/GoalGrid.tsx`, `src/components/report/GoalGrid.test.tsx`
- Delete: `src/components/report/SetupGrid.tsx`, `SetupGrid.test.tsx`, `SetupItemForm.tsx`
- Modify: `src/lib/teamGrid.ts` (keep `bidsPlan`, `setBids`, `fillBids`, `scaledSplit` and whatever `WeekPanel` still imports; delete the column algebra — `columns`, `columnKey`, `addColumn`, `removeColumn`, `renameColumn`, `retypeColumn`, `moveToColumn`, `fillColumn`, `fillTarget`, `setCell`, `setColumnDays`, `setColumnOptions`, `setColumnTarget`, `ownItems`, `addOwnItem`, `removeOwnItem`, `keyTaken`, `addTaken`, `movable`, `moveBlocked`, `retypeBlocked`, `setOwnWeek` — and their tests)
- Modify: `src/pages/Report.tsx` (render `GoalGrid` for `view=setup`; the link label becomes "Set the week's goals")

**Interfaces:**
- Consumes: `getTeamWeek` / `putTeamWeek` with the shrunk row (Task 1).
- Produces: `<GoalGrid week={string} onDirtyChange={(dirty: boolean) => void} />`
  - Columns: `Person | Bids Mon–Fri | Bids Saturday | Bidder bids | Interviews | Bids total | Their plan`, a footer `Team` row summing each column, "was N" (amber, `title="Last week: N"`) on a cell that differs from last week's read. A person whose `satGoal` is null shows the implied even share with the existing "even split until edited" hint, and that cell is only sent when the admin edits it.
  - Header buttons open an `ActionMenu` / `Modal` with **Set for everyone** (one number, Apply) and the applied change is undoable through `notify.action`.
  - Toolbar: a `badge-success` "Saved" / `badge-warning` "Unsaved changes" chip, **Copy last week** (fills every row from last week's read, undoable), **Save goals** (`Button busy busyLabel="Saving…"`, disabled when not dirty).
  - "Their plan" reads `plannedDays`: `All six days planned` / `N of 6 days planned` / `No days planned yet` / `—` when the person has no goal.
  - A save sends only edited rows plus rows with no saved plan; per-row failures stay on screen with the person named, typed values kept, and the rows that saved are not re-sent on retry.
  - Three data states: `SkeletonTable`, `ErrorState` + Retry, `EmptyState` ("No teammates yet").

- [ ] **Step 1: Write the failing tests**

```tsx
it('shows four number columns and the team totals', () => { /* 1,000 / 200 / 500 / 6 and the Team row */ });
it('shows an unedited Saturday share as the even split, and does not send it', () => { /* hint shown; row omits satGoal */ });
it('marks a number that changed since last week', () => { /* "was 900" */ });
it('sets a column for everyone, and the change can be undone', () => { /* notify.action with Undo */ });
it('copies last week into every row', () => { /* each row takes last week\'s numbers */ });
it('sends only the rows the admin edited', () => { /* putTeamWeek called with one row */ });
it('keeps typed numbers and names the person when a row fails', () => { /* "Ana Torres", input still 1,200 */ });
it('says who has not planned their days yet', () => { /* "No days planned yet" */ });
it('disables Save goals until something changes', () => { /* disabled, then enabled */ });
it('shows the error state with Retry when the team read fails', () => { /* ErrorState */ });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/components/report/GoalGrid.test.tsx`
Expected: FAIL — component missing.

- [ ] **Step 3: Implement `GoalGrid`, then delete `SetupGrid`, `SetupItemForm` and the dead `teamGrid` exports**

Keep the existing dirty guard (`onDirtyChange` + the page's leave confirm) and the `beforeunload` warning.

- [ ] **Step 4: Run the grid, page and lib tests**

Run: `npx vitest run src/components/report/GoalGrid.test.tsx src/pages/Report.test.tsx && node --test tests/weekSplit.test.mjs && npm run lint`
Expected: PASS. `grep -rn "SetupGrid\|SetupItemForm" src/` returns nothing.

- [ ] **Step 5: Commit**

```bash
git add -A src/components/report src/lib/teamGrid.ts src/pages/Report.tsx
git commit -m "feat(plans): the admin sets three goal numbers per person"
```

---

### Task 7: the team table's total row, and the row-click fix

**Files:**
- Modify: `src/components/report/TeamTable.tsx`
- Test: `src/components/report/TeamTable.test.tsx` (extend)

**Interfaces:**
- Produces: a `tfoot` "Team" row summing goal and done for bids and interviews; the row click becomes a stretched `<button>` in the name cell (`reveal-scope` on the row) instead of `onClick` on `<tr>` (audit finding 12).

- [ ] **Step 1: Write the failing tests**

```tsx
it('adds a team total row', () => { /* "Team", summed bids and interviews */ });
it('opens a person from the keyboard', () => { /* the name button has the row\'s action, no onClick on tr */ });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/components/report/TeamTable.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement both**

- [ ] **Step 4: Run them to verify they pass**

Run: `npx vitest run src/components/report/TeamTable.test.tsx && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/report/TeamTable.tsx src/components/report/TeamTable.test.tsx
git commit -m "feat(plans): team totals against the goals the admin set"
```

---

### Task 8: the pre-PR pass

- [ ] **Step 1: Run every test the change touches**

Run: `npx vitest run src/pages/Report.test.tsx src/components/report && npm run test:node && npm run lint`
Expected: PASS.

- [ ] **Step 2: Check the page by hand (guidelines §11)**

`npm run dev`, then: 1440 px light, 1440 px dark, 390 px wide; slow network (skeletons); a failing request (error + Retry); a week with no goal and no plan (nothing empty-states the whole page); double-click Save goals and a day input (one request); one pass with the keyboard only (every number cell, the column menus, Split evenly, the update button).

- [ ] **Step 3: Commit anything the pass fixed**

```bash
git add -A
git commit -m "fix(plans): review pass at 1440 light/dark and 390"
```
