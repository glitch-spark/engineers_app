# Modern Web Guidance + consistent UI/UX — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the whole frontend in line with Google Chrome's Modern Web Guidance and one consistent UI/UX: every slow action shows it is working and can't be fired twice, every data view has loading / error / empty states, the same thing looks the same everywhere, with subtle reduced-motion-aware animation.

**Architecture:** Fix the shared layer first (CSS component layer, buttons, spinners, states, dialogs, panels, menus, auth/data defaults) so most inconsistencies disappear at the source; then five area passes adopt the shared pieces page by page and fix the area's bugs. A private sandbox (own mongod, backend, mock AI, Vite) is used for before/after screenshots and edge-case probes.

**Tech Stack:** React 18, Vite 5, Tailwind 3, SWR 2, react-router 6, vitest 2 + Testing Library (jsdom), Playwright (Python, system Chrome) for the sandbox.

**Spec:** `CLAUDE.md` (Rule 1 Modern Web Guidance, Rule 2 consistency) and `docs/ui-ux-guidelines.md` (the UI/UX guide). Findings that drive the work (this machine): `C:\Users\Administrator\Downloads\engineer - Copy\wt\ux-sandbox-modern\audit\` — `a1-shell-shared-accounts.md`, `a2-jobs.md`, `a3-resume.md`, `a4-interviews.md`, `a5-bidders-plans-dash.md` (code audits, ~320 findings with `path:line`), `runtime-crawl.md` (57 routes × light/dark/390 px + roles), `runtime-probes.md` (slow / failing / empty API, 20 actions), `legacy-scan-summary.md` (Modern Web Guidance `legacy-scan`: 29 findings).

## What the audit found (summary)

| Problem | Where | Fixed by |
|---|---|---|
| Failed loads render as "no data" (11 pages); `/auth/me` failure logs people out | Users, Profiles, Transactions, Interviews, Callers, Generated, Prompt tests, Tailor resume, alerts | Tasks 1–2 (states, auth), 3–7 |
| Async actions without busy state / double submit (≈250 actions listed, ~40 % unguarded) | everywhere; worst: row actions, instant-save selects, PDF downloads, confirms that close early | Task 0 (`Button`, `useAsyncAction`), Task 2 (confirm), 3–7 |
| Component classes beat Tailwind utilities (overrides silently ignored) | `src/index.css` outside `@layer` | Task 1 |
| Dark mode: primary buttons invisible, blue frame around page content | `.btn`, `html.dark :focus-visible` | Task 1 |
| `window.confirm` (13×), `btn-secondary` (undefined), 3 segmented styles, 4 spinner kinds, 4 date formats, Title Case copy | across areas | Tasks 1–7 |
| 21 of 57 routes scroll sideways at 390 px; content cut at 1440 px | Plans, Home, Jobs, Prompt tests, Callers, InterviewFocus… | Task 1 (shell/table-wrap), 3–7 |
| No motion on side panels, no exit animations, reduced motion stops spinners | Modal, SidePanel, `index.css` | Tasks 1–2 |
| Legacy patterns (Modern Web Guidance scan) | IME-unsafe Enter (6), `[...a].sort()` (21), password autocomplete (1), switch (1) | Tasks 1, 3–7 |

Out of scope (backend or product decisions, listed in the final report): Add User creates accounts without a password (`routers/users.py`), Transactions totals count rejected rows, Plans team list includes unapproved users, admin filters defaulting to the first teammate (by design, `useFirstTeamMember`), native `<dialog>` migration (toasts render inside `#root` and would sit under the top layer; keep the custom `useDialog` focus trap for now).

## Global Constraints

- Frontend only: no backend changes, no new npm dependencies, no animation or UI libraries.
- Existing props of shared components stay backward compatible (new props are optional).
- Browser support: Baseline *widely available* without fallback; newer features only as progressive enhancement (`@supports`).
- Copy: sentence case; busy labels are verb + "…" ("Saving…"); create actions "New <thing>"; no "Working…", no raw "HTTP 500".
- Colours: zinc + sky; emerald/amber/red only for status; every light class has a `dark:` pair.
- Motion: `opacity`/`transform` only; 150 ms (press/hover), 200–250 ms (dialogs, menus, page), 300 ms (panels); easing `cubic-bezier(0.22, 1, 0.36, 1)`; reduced motion = no movement, spinners slower (never stopped), nothing waits for `transitionend`.
- Machine: 4 GB RAM shared with production MongoDB on :27017 (never touch it). Every vitest / tsc / vite build / Playwright run goes through the lock: `"C:\Users\Administrator\Downloads\engineer - Copy\engineers_backend\.venv\Scripts\python.exe" -X utf8 "C:\Users\Administrator\Downloads\engineer - Copy\wt\ux-sandbox-modern\heavy.py" --cwd "C:\Users\Administrator\Downloads\engineer - Copy\wt\app-modern-web" -- npx vitest run <files> --poolOptions.forks.maxForks=1 --poolOptions.forks.minForks=1`. Run only the test files that cover your change; the controller runs the full suite.
- Parallel tasks share one worktree (`wt/app-modern-web`, branch `feat/modern-web-ux`): edit only the files your task owns; implementers do not commit (the controller commits per task after review).

## Review Focus

1. A double click or Enter on a slow action sends exactly one request (tests: `useAsyncAction` "runs the action once while it is pending"; Task 2 `useConfirmDialog` "confirms once while the action runs"; each area task's double-submit test).
2. A failed request shows `ErrorState` with Retry, never the empty state (Task 1 `TableStateRow` "error wins over empty"; each area task's "failed load is not empty" test).
3. Changing filter / page / week keeps the old rows, the toolbar and `Pagination` mounted, and focus on the control (Task 1 `Pagination` "stays mounted while the next page loads"; Tasks 3, 5, 7 list tests).
4. Escape / backdrop / X while a save is pending does not close or lose work; a dirty form asks first (Task 2 `Modal` and `SidePanel` busy/dirty tests).
5. Reduced motion: closing still unmounts (no `transitionend` wait) and spinners keep turning slowly (Task 2 "unmounts after the close duration without transitionend"; Task 1 CSS check); date-only strings keep their calendar day in every time zone (Task 1 `dates` test with `TZ=America/Los_Angeles`).

---

### Task 0: Skill, rules, guide and contracts (done by the controller)

**Files:** `.claude/skills/modern-web-guidance/**` (upstream v1.0.4 @ 583b65a + LICENSE), `.mwgrc`, `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/ui-guidelines.mdc`, `docs/ui-ux-guidelines.md`, this plan; `src/components/Button.tsx`, `src/components/Spinner.tsx`, `src/lib/useAsyncAction.ts` + tests.

**Interfaces (produced, every later task consumes):**
- `Button` (default export, forwardRef): `ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary'|'accent'|'success'|'danger'|'outline'|'icon'; size?: 'md'|'sm'; busy?: boolean; busyLabel?: ReactNode; icon?: ReactNode }`. `type` defaults to `"button"`. Busy = `disabled` + `aria-busy="true"` + `Spinner` instead of `icon` + `busyLabel` instead of children.
- `Spinner` (default export): `{ size?: 'xs'|'sm'|'md'|'lg'; className?: string }` → `<span aria-hidden="true" class="spinner spinner-<size>">`.
- `useAsyncAction<A, R>(fn: (...a: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); error?: string | false; onSuccess?: (r: R) => void; onError?: (e: unknown) => void }): { run: (...a: A) => Promise<R | undefined>; pending: boolean }` — re-entry ignored while pending; failures go to `notify.error(err, error ?? 'Something went wrong')`.
- `friendlyMessage(err: unknown, fallback: string): string` in `src/lib/notify.ts` (used by `notify.error`): keeps a human server message; bare/generic text by status → 5xx "The server had a problem. Try again in a moment.", 401 "Your session has expired. Sign in again.", 403 "You don't have access to this.", 404 "It may have been deleted."; fetch network `TypeError` → "Can't reach the server. Check your connection and try again."; anything else → `fallback`. Never shows "HTTP 500".

- [x] Steps done: skill copied and CLI checked (`search` works), `legacy-scan` run, docs written, `Button.test.tsx` + `useAsyncAction.test.tsx` + `notify.test.ts` written failing, implemented, 16/16 passing.

---

### Task 1: Foundation A — styles and visual primitives

**Files:**
- Modify: `src/index.css`, `tailwind.config.cjs`, `tsconfig.json` (`lib`/`target` → `ES2023`), `src/lib/notify.ts`, `src/components/LoadingSpinner.tsx`, `src/components/Pagination.tsx`, `src/components/Segmented.tsx`, `src/components/Switch.tsx`, `src/components/AppShell.tsx`, `src/components/Select.tsx`, `src/components/filters/FilterBar.tsx`
- Create: `src/components/states.tsx`, `src/lib/dates.ts`
- Test: `src/components/states.test.tsx`, `src/lib/dates.test.ts`, `src/components/Pagination.test.tsx`, `src/lib/notify.test.ts` (extend existing tests of these files where they exist)

**Interfaces:**
- Consumes: Task 0 `Button`, `Spinner`.
- Produces:
  - CSS (all component classes inside `@layer components`, element/base rules inside `@layer base`; `:root` variables and `@keyframes` stay top-level):
    - `.spinner` = ring in `currentColor` (track `color-mix(in srgb, currentColor 25%, transparent)`), sizes `.spinner-xs|sm|md|lg` (12/16/24/32 px), spins 0.8 s; under `prefers-reduced-motion: reduce` it spins 2.4 s (never `none`). Same slowdown for `.animate-spin`; `.animate-pulse` keeps pulsing slower.
    - Every `btn*` class: `disabled:opacity-50 disabled:cursor-not-allowed` (outline included) and `[aria-busy="true"] { cursor: progress }`.
    - `.btn` dark mode: `dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white`.
    - `.refresh-region[aria-busy="true"]` dims to `opacity: .6` with a 150 ms opacity transition (refetch in progress).
    - `.table-wrap` gets `position: relative` and a scroll-hint shadow on the inline end while it can scroll (scroll-driven animation inside `@supports (animation-timeline: scroll())`, nothing without support).
    - Exit states used by Task 2: `.modal-overlay.is-closing` (opacity 0) and `.t-modal.is-closing` (opacity 0, scale .98) with `--modal-close-dur: 150ms`; `.drawer.is-closing` (translateX 100 %) and `.drawer-overlay.is-closing` (opacity 0) with `--drawer-close-dur: 200ms`; enter stays `.is-open`. Reduced motion: opacity only, no transform.
    - `.segmented-btn-active` and `.segmented-btn-active-neutral` = one raised neutral style (`bg-white text-zinc-900 shadow-sm`, dark `bg-zinc-700 text-white`).
    - `text-micro` (11 px) is the only small size token; `.form-group` defined (`space-y-1.5`) or its uses removed.
    - Fixes: `html.dark :focus-visible` must not beat `[tabindex="-1"]:focus-visible { outline: none }` (use `:where(html.dark) :focus-visible`); `html.dialog-open` keeps `scrollbar-gutter: stable` (no 15 px shift); replace the `animation/transition: none !important` reduced-motion blocks with motion that is only applied inside `@media (prefers-reduced-motion: no-preference)` (fades may stay).
    - Dynamic class names (`badge-${tone}` in `components/bidders/DayRow.tsx`, `pages/interviews/CallersDirectory.tsx`) stay working: add a `safelist` pattern in `tailwind.config.cjs` for `badge-(neutral|success|warning|danger|info)` (Tasks 6/7 may later replace them with static maps).
  - `states.tsx` named exports:
    - `LoadingState({ label = 'Loading…', size = 'md', className }: { label?: string; size?: 'sm'|'md'; className?: string })` — `role="status"`, `Spinner` + visible label.
    - `ErrorState({ title, error, onRetry, retrying, compact, className }: { title: string; error?: unknown; onRetry?: () => void; retrying?: boolean; compact?: boolean; className?: string })` — `role="alert"`, title + `friendlyMessage(error)` + outline small Retry `Button` (busy while `retrying`).
    - `EmptyState({ icon, title, description, action, compact, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; compact?: boolean; className?: string })` on `.empty-state`.
    - `TableStateRow({ colSpan, loading, error, onRetry, empty, errorTitle, skeletonRows = 3 }: { colSpan: number; loading?: boolean; error?: unknown; onRetry?: () => void; empty?: ReactNode; errorTitle?: string; skeletonRows?: number })` — renders skeleton rows when `loading`, else an `ErrorState` row when `error`, else the `empty` row; renders nothing when none apply. Error wins over empty.
  - `notify.ts` (`friendlyMessage` already exists from Task 0): `info`/`warn` use lucide `Info`/`AlertTriangle` icons instead of the 'i'/'!' glyphs; the action toast's button is keyboard reachable; `notify.promise` kept; dead `baseStyle` usage tidied.
  - `dates.ts`: `formatDate(value: string | number | Date | null | undefined, opts?: { timeZone?: string }): string` → "Dec 11, 2026"; `formatDateTime(...)` → "Dec 11, 2026, 9:57 AM"; `''`/null/invalid → "—"; a `YYYY-MM-DD` string is that calendar day in every time zone.
  - `Pagination`: same props + `loading?: boolean`; while `info` is undefined after having had a value, it keeps rendering the last value disabled (`aria-busy`), so focus on Next survives a page change. Per-page `<select>` uses the shared `select` styles.
  - `Segmented`: same props + `size?: 'sm'|'md'`; one visual (raised neutral); arrow keys move the selection (radio group pattern, roving `tabIndex`).
  - `Switch`: native switch attribute as progressive enhancement (`{...({ switch: '' } as Record<string, string>)}` on the checkbox) while keeping `role="switch"`.
  - `AppShell`: `main` uses `w-full max-w-[1920px] px-3 sm:px-6` (no `w-[94%]`); page content fades in on every pathname change with the Web Animations API on the existing wrapper (opacity 0→1 and translateY 4px→0, 200 ms; skipped under reduced motion; no remount of the page).

- [ ] **Step 1: Write failing tests** — `dates.test.ts`: `formatDate('2026-12-11')` is `"Dec 11, 2026"` with `process.env.TZ = 'America/Los_Angeles'` and with `'Asia/Tokyo'`; `formatDateTime('2026-12-11T14:57:00Z', { timeZone: 'America/New_York' })` is `"Dec 11, 2026, 9:57 AM"`; `formatDate(null)` and `formatDate('nope')` are `"—"`. `states.test.tsx`: "TableStateRow: error wins over empty" (error + empty → alert with Retry, no empty text), "Retry calls onRetry", "LoadingState is a status with its label", "EmptyState renders title, description and action". `Pagination.test.tsx`: "stays mounted while the next page loads" (rerender with `info={undefined} loading` keeps the nav and the focused Next button). (`friendlyMessage` is already tested in `src/lib/notify.test.ts`.)
- [ ] **Step 2: Run them** through `heavy.py` (command in Global Constraints) — expect FAIL (missing exports).
- [ ] **Step 3: Implement** the CSS changes, `states.tsx`, `dates.ts`, `notify.ts`, `Pagination`, `Segmented`, `Switch`, `AppShell`, `Select`/`FilterBar` label style = `form-label`, `LoadingSpinner` (keep its exports and props; draw with `Spinner`; Skeleton helpers unchanged but sized by props), `tsconfig` ES2023.
- [ ] **Step 4: Run** the new tests plus the existing tests of every file you touched (`Pagination`, `Segmented`, `Sidebar`, `App.redirects`, `DateRangeFilter*`, `SearchFilter`) — expect PASS; then `npx tsc -b --noEmit` through `heavy.py` — expect no errors.
- [ ] **Step 5: Build check** `npx vite build --outDir C:\Users\ADMINI~1\AppData\Local\Temp\mwg-build` through `heavy.py` and confirm `badge-success`, `spinner-xs`, `segmented-btn-active`, `refresh-region` are in the CSS bundle and `.input` comes before `.w-24` in it; delete that build folder afterwards.
- [ ] **Step 6: Report** the files changed and anything a later task must know (the controller commits: `feat(ui): component layer, busy/disabled/dark button states, shared loading/error/empty states, dates`).

---

### Task 2: Foundation B — dialogs, panels, menus, confirm, auth

**Files:**
- Modify: `src/components/Modal.tsx`, `src/components/ConfirmDialog.tsx`, `src/components/SidePanel.tsx`, `src/components/ActionMenu.tsx`, `src/lib/useDialog.ts`, `src/auth/AuthContext.tsx`, `src/auth/AuthGuard.tsx`
- Create: `src/components/useConfirmDialog.tsx`, `src/lib/motion.ts`
- Test: `src/components/Modal.test.tsx`, `src/components/SidePanel.test.tsx`, `src/components/useConfirmDialog.test.tsx`, `src/components/ActionMenu.test.tsx`, `src/auth/AuthContext.test.tsx` (extend where they exist)

**Interfaces:**
- Consumes: Task 0 `Button`, `useAsyncAction`; Task 1 CSS class names `is-open` / `is-closing` on `.modal-overlay`, `.t-modal`, `.drawer`, `.drawer-overlay` (write against the names; Task 1 runs in parallel).
- Produces:
  - `motion.ts`: `export const MODAL_CLOSE_MS = 150; export const DRAWER_CLOSE_MS = 200; export function prefersReducedMotion(): boolean`.
  - `Modal` new optional props: `busy?: boolean` (Escape, backdrop and X do nothing while busy; X shows disabled), `footer?: ReactNode` (right-aligned bar under the scrolling body, `gap-2`), `initialFocus?: RefObject<HTMLElement>`. Closing keeps it mounted with `is-closing` for `MODAL_CLOSE_MS` (0 under reduced motion) via a timeout, then unmounts. Heights use `dvh`.
  - `ConfirmDialog` new optional props: `busyLabel?: string` (default "Working…" replaced by the verb from `confirmLabel` + "…", e.g. "Deleting…"), `error?: ReactNode` (shown above the buttons, `role="alert"`). While `busy`: Modal `busy`, confirm `Button busy`. Danger tone focuses Cancel first.
  - `useConfirmDialog(): [confirm: (opts: ConfirmOptions) => Promise<boolean>, dialog: ReactElement | null]` with `ConfirmOptions = { title: string; body: ReactNode; confirmLabel?: string; busyLabel?: string; tone?: 'danger' | 'default'; action?: () => Promise<unknown> }`. The caller renders `{dialog}`. Without `action`: resolves `true` on confirm, `false` on cancel/Escape. With `action`: confirm runs it with the busy state (a second click is ignored); success closes and resolves `true`; failure keeps the dialog open with `friendlyMessage(err)` as `error`, Cancel then resolves `false`.
  - `SidePanel` new optional prop `busy?: boolean` (blocks closing); `dirty` now asks with `useConfirmDialog` ("Discard unsaved changes?", confirm "Discard", tone danger) instead of `window.confirm`; rendered through a portal to `document.body`; uses `.drawer` / `.drawer-overlay` with `is-open` on the next frame and `is-closing` for `DRAWER_CLOSE_MS` before unmounting; overlay and panel share `top-16`; body `overscroll-contain`; subtitle `text-sm`.
  - `useDialog`: restores focus to the opener only if it is still connected, else to `options.fallbackFocus?.current` or `#main`; ignores Escape whose target is inside `[role="menu"]`, `[role="listbox"]` or `[data-keep-escape]`; the `FOCUSABLE` list skips `[hidden]`, `[inert]` and `disabled` controls.
  - `ActionMenu`: `ActionItem` gains `disabled?: boolean` and `busy?: boolean`; the first enabled item is focused once the menu is positioned; ArrowUp/ArrowDown/Home/End move; Escape closes the menu only (does not reach a dialog behind it) and focuses the trigger; picking an item focuses the trigger before running it.
  - `AuthContext`: only `401`/`403` from `/auth/me` clears the token; other failures keep it and expose `authError: unknown` + `retryAuth(): void`; `AuthGuard` shows a full-page message ("Can't reach the server" + `friendlyMessage(authError, …)`) with a Retry `Button` instead of logging out (plain markup on `.alert-error`; the controller swaps in Task 1's `ErrorState` after both land). Logout also clears the SWR cache (`mutate(() => true, undefined, { revalidate: false })` from `swr`).

- [ ] **Step 1: Write failing tests** — `useConfirmDialog.test.tsx`: "resolves true on confirm and false on cancel"; "confirms once while the action runs" (action is a pending promise, two clicks → action called once, button `aria-busy`); "a failed action keeps the dialog open with the error and Cancel resolves false". `Modal.test.tsx`: "Escape and the backdrop do nothing while busy"; "unmounts after the close duration without transitionend" (fake timers, `open` → false, still in DOM, advance `MODAL_CLOSE_MS`, gone). `SidePanel.test.tsx`: "asks before discarding when dirty, with a dialog not window.confirm" (`window.confirm` spy never called; Discard closes); "renders into document.body". `ActionMenu.test.tsx`: "focuses the first item, arrows move, Escape closes and refocuses the trigger"; "Escape inside a Modal closes only the menu". `AuthContext.test.tsx`: "a 500 from /auth/me keeps the token and shows Retry"; "a 401 clears the token".
- [ ] **Step 2: Run them** through `heavy.py` — expect FAIL.
- [ ] **Step 3: Implement** the interfaces above. Keep every existing prop working; check all current `SidePanel`/`Modal`/`ConfirmDialog` callers still type-check (`grep -rn "<SidePanel\|<Modal\|<ConfirmDialog" src`).
- [ ] **Step 4: Run** the new tests plus existing tests that render these components (`grep -rln "SidePanel\|Modal\|ConfirmDialog\|ActionMenu" src --include=*.test.tsx`) — expect PASS (update a test only when its expectation was the old behaviour, e.g. a `window.confirm` spy on SidePanel), then `npx tsc -b --noEmit` — expect no errors.
- [ ] **Step 5: Report** (controller commits: `feat(ui): dialogs with exit motion and busy lock, animated portaled side panel, useConfirmDialog, keyboard menus, resilient auth check`).

---

### Tasks 3–7: Area passes (run in parallel after Tasks 1–2 are committed)

Each area task owns the files listed for it and nothing else. The shared files from Tasks 0–2 are read-only; if one needs a change, describe it in the report.

**Every area task does, in its own files:**
1. **Async actions** — every row of the area audit's "Async actions" table that lacks a busy state or guard: `useAsyncAction` + `Button busy busyLabel` (or `aria-busy`/`disabled` + `Spinner` for custom controls). Confirms → `useConfirmDialog` with `action`. Instant-save selects/toggles: optimistic value + disabled + `Spinner` while saving, revert on error. Debounced autosave: `role="status"` "Saving…/Saved/Couldn't save — Retry".
2. **Data views** — every row of the "Data views" table: `LoadingState`/skeletons (sized like the content) on first load, `ErrorState` with Retry (`mutate`) on error, `EmptyState` (filters-aware) when empty, `keepPreviousData: true` + `.refresh-region` + `aria-busy` while refetching; never unmount toolbars or `Pagination`.
3. **Consistency** — the audit's category B items and the crawl's "same action, different looks": shared classes/`Button`, `useConfirmDialog` instead of `window.confirm`, Cancel = outline, "New <thing>" create buttons, sentence case, `formatDate`/`formatDateTime` for visible dates, badge classes for status, `Segmented` for option groups, zinc/sky palette with `dark:` pairs, remove `!w-*` workarounds now that utilities win.
4. **Modern Web Guidance** — the `legacy-scan-summary.md` items in the task's files (`toSorted`/`toReversed`/`findLast`, `if (e.key === 'Enter' && !e.nativeEvent.isComposing)`, `autocomplete`, switch), plus the audit's category C/D items: real buttons/links instead of clickable `div`/`tr` (stretched-button pattern), labels/`autocomplete`/`inputMode`, `dvh`, `overflow-wrap: anywhere` (`break-words`) on user text, `role="status"` for async status lines, `aria-label` on icon buttons. Before each kind of change, `retrieve` its guide (ids in the audit or `search`).
5. **Bugs** — every high and medium category-E item, and the runtime reports' items for the task's routes (390 px overflow, cut-off columns, focus lost after actions).
6. **Tests** — at least: one double-submit test for the area's most used async action ("sends one request on a double click"), one "failed load shows ErrorState with Retry, not the empty text" test for the area's main list, for Tasks 3, 5 and 7 one "keeps the rows and the pager while the next page loads" test on a paginated list, plus updates to existing tests whose expectations encoded the old behaviour (e.g. `window.confirm` spies → click the dialog's confirm button). Run the area's test files + `tsc` through `heavy.py`.
7. **Report** — files changed, audit items fixed (by id), items skipped with the reason (needs backend / product decision / too risky), anything the shared layer should change.

Low-severity items are fixed when they are quick and safe; skipping one needs a one-line reason in the report.

### Task 3: Shell, accounts, users, transactions, settings, public pages

**Files:** `src/components/Topbar.tsx`, `Sidebar.tsx`, `AlertsPopover.tsx`, `NameWithAvatar.tsx`, `CountrySelect.tsx`, `ModelSelect.tsx`, `MultiSelect.tsx`, `Tabs.tsx`, `TransactionChart.tsx`, `ThemeToggle.tsx`, `Logo.tsx`, `src/components/auth/**`, `src/components/filters/DateRangeFilter.tsx`, `SearchFilter.tsx`, `src/components/profiles/**`, `src/pages/{Home,Login,Register,Profile,Accounts,AccountEdit,Transactions,Users,SharedPrompts}.tsx`, their tests; delete dead `src/pages/JobApplies.tsx` (confirm nothing imports it).
**Audit:** `a1-shell-shared-accounts.md` (all but the Foundation section), crawl findings 6 (UI side only), 7, 9, 13–16, probes 3–4, 6. Must include: Profiles/Transactions/Users/alerts failed-load ≠ empty; Transactions/Users row actions busy + one request; Accounts Generate checkbox and AccountEdit Country/Region instant-save; Shared prompts must not be editable (or lose typed text) while loading; amount field accepts "-"; account settings Title Case → sentence case and `autocomplete` tokens (`current-password`, `new-password`); Users/Transactions dates via `formatDate`; avatar style consistent (`NameWithAvatar`); alerts popover long words wrap; StoriesEditor IME-safe Enter.

### Task 4: Job pipeline and job applies

**Files:** `src/pages/Jobs.tsx`, `src/pages/JobApplyRun.tsx`, `src/components/jobs/**`, `src/components/jobScraper/**`, `src/components/jobApplies/**`, `src/components/interview/ApplicationQuestions.tsx`, `src/lib/{jobsChips,jobsDay,jobScraperFilters,jobApplyRunFilters}.ts`, their tests.
**Audit:** `a2-jobs.md`, crawl findings 3–4 (Jobs, Job review), probes 5, 6, 7, 9. Must include: E1 description reverts after Save; PDF downloads busy + guarded; step tables show a skeleton (not an empty box) and keep rows on refetch; failed fetches never stay "Loading…" forever nor show "No jobs"; row and More-actions items busy/guarded, "Tailor all" confirm stays open while running; side panel footer actions guarded; schedule weekday toggles show on/off; discard guard via `useConfirmDialog`; downloads = outline buttons in table and panel; Job review "Approve" not cut at 1440 px; To apply table and side panel fit 390 px (close button visible); Copy cover letter shows progress and does not fetch twice; IME-safe Enter (StepTable, ReviewTable, JobInfoPanel, JobApplyRun).

### Task 5: Resumes and prompt evals

**Files:** `src/pages/{Resume,Generated,ResumePromptEval}.tsx`, `src/components/promptEval/**`, `src/components/prompts/**`, `src/components/{ResumeTabs,ResumesSection,ResumePromptField,ResumeStylingEditor}.tsx`, `src/lib/{resumeParser,resumeStyles,resumeViewer,templatePreview,useModelChoice,generatedFilters,promptEvalFilters,downloadDir}.ts`, their tests.
**Audit:** `a3-resume.md`, crawl findings 4 (Generated), 7 (segmented in New eval), 10 (run labels). Must include: E1 auto-download only for resumes that finish while the page is open (never older ones after a page/filter change); E2 Generate keeps the form and shows the reasons when queueing fails; failed loads ≠ "You don't own any profiles"/"No resumes yet"/"No evals yet"; NewEvalPanel never stuck on "Loading resume units…" and Run eval disabled until units are loaded; Generated keeps the table and pager while paging and polls only while something runs; bulk download toast tells the truth (zip vs folder, skipped files) and cancelling the folder picker downloads nothing; 5 `window.confirm` → `useConfirmDialog`; status pills → `badge-*`; RunDetail rows keep their cells for screen readers (stretched button, not `tr role=button`) and the live region stays mounted; Generated table columns not truncated at 1440 px.

### Task 6: Interviews and callers

**Files:** `src/pages/interviews/**`, `src/pages/InterviewFocus.tsx`, `src/components/interview/**` except `ApplicationQuestions.tsx`, `src/components/InterviewTabs.tsx`, `src/lib/{interviewFilters,interviewForm,interviewPanelInfo,interviewTimezone,useInterviewTimezone,interviewBriefPdf,roundDetails,stageBadge,calendarLayout,callerColors,callerLogin,useCallers,payCopy}.ts`, their tests.
**Audit:** `a4-interviews.md`, crawl findings 4 (Caller interviews), 12, 15 (env var text), 17 (InterviewFocus, Manage callers), probes 3, 8. Must include: E1 interview form asks before discarding (dirty guard on Escape/backdrop/X); failed loads ≠ "No interviews match"; Status and caller selects: optimistic + busy + no save per arrow key (commit on change of a settled value: save on `change` but ignore keyboard-driven intermediate changes by saving on blur/Enter for keyboard users, or use a confirm-less listbox — pick the simplest that passes the double-save test); RescheduleDialog/CallerLoginDialog/useNeedsInputActions/CallerTeams busy states; InterviewFocus delete via `useConfirmDialog` with `action`; month calendar usable at 390 px (agenda list below `sm`); InterviewFocus header wraps at 390 px; E2–E4 (time zone change with open form, overlapping note autosaves, stale notes); canceled rounds look canceled on the calendar; first hour label not clipped; "Not connected — set SLACK_CALLERS_BOT_TOKEN" → human text; Manage callers: one "New team" entry point and consistent button sizes; Caller teams block does not push the table down (reserve space).

### Task 7: Bidders, bids, plans, home, statistics

**Files:** `src/pages/{Bidders,Dashboard,Report,Statistics,Leaderboard}.tsx`, `src/components/{bidders,bids,dashboard,home,insights,report,statistics,stats}/**`, `src/lib/{bidderFilters,bidderInsights,bidderPage,bidsUrl,bidsWords,teamGrid,planDays,planView,reportWeek,week,leaderboardUI,scoreTrend,aiUsageBreakdown,aiUsagePeriod,profileMetrics,useReportClock}.ts(x)`, their tests.
**Audit:** `a5-bidders-plans-dash.md`, crawl findings 3–4 (Plans, Home), 7 (week navigators), 8 (UI side), 9 (Home grid alignment), 10, 14 (amber contrast), probes 8. Must include: Bids/Home/Plans keep data on week/period change (no skeleton flash, WeekNav stays mounted, focus kept); Home autosave status line + announced failure + flush failure surfaced; late blocks don't push content (reserve space or render below); Statistics "Try again" becomes a Retry button; pending items / alerts show errors; invite code busy + one code per click; `btn-secondary` → outline Cancel; 3 `window.confirm` → `useConfirmDialog`; FocusReview overlay becomes a real modal (`role="dialog"`, `aria-modal`, `useDialog` focus trap); AI usage no skeleton flash; Plans "Plan the week" grid fits (no page-wide scroll at 1440 px) and Home/Plans fit 390 px; one week-navigator look; Home week grid cells aligned with headers; amber text `-700`; long words wrap; SetupGrid uses the shared `Switch`; PlanItemsEditor IME-safe Enter.

---

### Task 8: Verification in the sandbox (controller)

- [ ] Full type check and tests through `heavy.py`: `npx tsc -b --noEmit`; `npx vitest run --poolOptions.forks.maxForks=2 --poolOptions.forks.minForks=1`; `npm run test:node` (known pre-existing failure: `tests/jobsChips.test.mjs` "chip text per state"). Expected: everything else passes.
- [ ] `npx vite build` into a temp folder: succeeds; delete the output.
- [ ] Sandbox (`wt/ux-sandbox-modern`, app :3006 serves this worktree): re-run `crawl.py shots/after`, `probe_loading.py`, `probe_errors.py`, `probe_empty.py`, `probe_actions.py` with an `after` output folder; compare against `shots/before` and the reports. Expected: no new console errors; 390 px overflow list shrinks; no "no data" on 500; every probed action shows feedback < 200 ms and sends one request.
- [ ] Compose before/after images for the user (key pages light/dark/390, a loading state, an error state, a busy button, a confirm dialog) into `wt/ux-sandbox-modern/shots/compare/`.

### Task 9: Whole-branch review

- [ ] A fresh reviewer reads `git diff origin/main...feat/modern-web-ux` against `CLAUDE.md`, `docs/ui-ux-guidelines.md` and this plan; fix what it confirms; re-run the affected tests; final commit.
