# UI/UX audit — engineers_app (2026-12-15)

Scope: the whole SPA (all 30+ routes), checked against `docs/ui-ux-guidelines.md`, `CLAUDE.md` and general UX/WCAG practice.
Method: automated pattern scan of `src/` and a line-by-line review in four areas. Every finding cites the code it is based on.
Not done: a live click-through in the browser, because a local backend shares the production database. Before shipping
the fixes, run the guideline §11 pass (1440 light/dark, 390 px, Slow 4G, failing request, keyboard only).

## Verdict

The foundation is strong. `Modal`, `SidePanel`, `ConfirmDialog`, `states.tsx`, `Button busy`, `friendlyMessage`, focus
return, reduced motion and `keepPreviousData` are well built, and the newer pages (Jobs/StepTable, Transactions,
Generated, the interview lists) follow them. The automated scan found 0 `window.confirm`, 0 `100vh` and 0 unsanitized
HTML, with no gray/slate colours.

The problems are concentrated, not everywhere. Eight cross-cutting themes cover about 80 % of the findings, and most of
them can be fixed once in a shared place.

| # | Theme | Effect on users | Fix once in |
|---|---|---|---|
| T1 | **Typed work lost on in-app navigation** | Prompts, goals, job descriptions, interview forms and notes disappear without a warning | Switch to `createBrowserRouter` and add a shared `useLeaveGuard` (`useBlocker` + `useConfirmDialog`) |
| T2 | **Failures that stay silent** (spinners that never stop, an empty state shown for an error, blocks that vanish) | People see the wrong thing, or wait forever | Apply the `InlineError`/`ErrorState` + Retry rule everywhere |
| T3 | **The jobApplies cluster bypasses the shared primitives** | Confirms close before the work runs, no busy labels, clicks that seem to do nothing | Move JobApplyRun, JobInfoPanel, Suggestions and BucketJobs onto `useConfirmDialog({action})`, `Button busy` and `useAsyncAction` |
| T4 | **Mobile (390 px)** | Navigation is icons only, with labels hidden in `title`; some tables and panels overflow or sit off-screen | AppShell drawer nav; `overflow-x-auto` wrappers |
| T5 | **Load performance** | The whole 1.73 MB bundle loads on `/login`; every reload shows a full-screen spinner | `React.lazy` per route; optimistic auth from the stored user |
| T6 | **Numbers that mislead** | Sorting covers only the current page, "+100 %" is shown from 0, percentage change is mixed with points, numbers are left-aligned | Server-side sort; fix `deltaPct`; `text-right tabular-nums` |
| T7 | **Focus and colour-only status** | Weak focus rings, focus dropped to `<body>`, verdicts shown only by green/red | Shared focus ring token; sr-only text or arrow glyphs |
| T8 | **Consistency and copy** | "stage" vs "round", Title Case, `text-[Npx]`, off-palette blue/indigo/violet, dead components | Rename, run a sweep, delete dead code |

## Roadmap

**Phase 1 — Stop losing work and hiding failures (T1, T2). Highest value.**
1. Data router plus `useLeaveGuard`. Apply it to AccountEdit prompts, GoalGrid, SharedPrompts (also add dirty tracking), Resume JD and
   JobInfoPanel (also on row switch).
2. Interview panel: send Cancel through the SidePanel guarded close (`cancelLabel`). InterviewFocus notes: retry toast on a failed
   unmount save, plus a `pagehide` flush.
3. Silent failures: JobApplyRun dry-run count, ApplicationFields profiles, EvaluationCard polling, CallersDirectory overview,
   InterviewTotals, Leaderboard (with `keepPreviousData` too).

**Phase 2 — Speed and mobile (T4, T5).**
4. Lazy-load every route except Login/Home. Re-measure the main chunk (it was 1.73 MB).
5. Optimistic auth when a stored user exists.
6. A labelled drawer nav below `md` instead of the icon rail.
7. 390 px fixes: MyHome location table, the JobInfoPanel position below `lg`, the CalendarWeek 640–800 px band.

**Phase 3 — Job apply workflow (T3).**
8. Move the jobApplies cluster onto the shared primitives (this closes 8 findings in one pass).
9. Simplify JobApplyRun: one primary next action, put the workflow cards in the order Tailor → Export → Apply without nested numbering,
   move the filters into a collapsible area, offer one way to tailor instead of five, and split the 1433-line file.

**Phase 4 — Numbers you can trust (T6).**
10. Server-side sort on Accounts; fix `deltaPct` ("new" when the previous value is 0, points for rates); right-align numbers and use
    `table-head` in the Statistics tables; turn the ConversionTab sentence into StatTiles; fix the Leaderboard sparkline colours and legend.

**Phase 5 — Accessibility and polish (T7, T8).**
11. Focus: the `.nav-item` ring, ActionMenu items, Profile password form, calendar event labels with dates.
12. Colour-only status: StepTable score, ConversionTable bars, RateTable you-vs-team, RoundTrail dots.
13. Copy and consistency: "round" everywhere, sentence case, `text-[Npx]` → scale tokens, off-palette colours, rem font sizes.
14. Delete dead code: `RangeBar`, `TeamWeekTable` (default export), `MetricsCard`, `TeamOverview`, the `isAuth` branch in AppShell.

---

## All findings

Severity: **H** = data loss, a blocked task or a broken core flow · **M** = real friction or a guideline breach that users notice · **L** = polish.

### A. App shell, auth, admin, shared primitives

| Sev | Where | Problem | Fix |
|---|---|---|---|
| H | `src/App.tsx:11-29` | All 19 pages are imported eagerly; the main chunk is 1.73 MB (dist built 09:08 today) and all of it loads on `/login` | `React.lazy` per route + `Suspense` with `LoadingState`; keep Login/Home eager |
| H | `src/components/AppShell.tsx:36-38`, `src/components/Sidebar.tsx:97,101` | Below 768 px the nav is an icon-only rail; the 10 labels exist only in `title`, which touch users never see; it takes 76 of 390 px | A Topbar menu button that opens a labelled drawer (SidePanel focus pattern) |
| M | `src/auth/AuthContext.tsx:39,43-69`, `src/auth/AuthGuard.tsx:12-17` | A full-screen spinner shows on every reload until `/me` returns, even when a stored user exists | Start `ready=true` when a stored user exists and check `/me` in the background |
| M | `src/index.css:666` | The `.nav-item` focus ring `ring-sky-500/60` is about 2:1 on white, below the 3:1 WCAG 1.4.11 minimum | `ring-sky-600 dark:ring-sky-400` |
| M | `src/components/ActionMenu.tsx:153` | A focused menu item is marked only by `focus:bg-zinc-100`, with the outline removed | Add `focus-visible:ring-2 ring-inset ring-sky-600` |
| M | `tailwind.config.cjs:121-129` | Font sizes are in px, so the browser's font-size setting is ignored, despite the comment saying it is honoured | Use rem |
| M | `src/pages/Dashboard.tsx:136,150` | An admin's Home always opens on the empty "Nobody picked yet" state | Remember the last person picked, or show a team summary |
| M | `src/pages/Profile.tsx:179-180,218-223,433-437` | Opening or closing the change-password form drops focus to `<body>` | Focus the first field on open and return focus to the trigger on close |
| M | `src/pages/Login.tsx:88,93`, `src/pages/Register.tsx:15,75` | The notice and error boxes have no `dark:` pair and show as bright boxes on the dark card | Use the `alert-error` / `banner-info` classes |
| M | `src/pages/Login.tsx`, `src/pages/Users.tsx:457-476` | No way to recover a password: no hint on Login, no admin reset | Add "Reset password" in the edit-user dialog and "Forgot your password? Ask an admin." on Login |
| M | `src/components/home/MyHome.tsx:325-347` | The bids-by-location table has no scroll wrapper, so it overflows at 390 px | Wrap it in `overflow-x-auto` like WeekTable |
| M | `src/pages/Users.tsx:362-369,478-485` | An admin can delete their own account or demote themselves | Disable both for the signed-in user and show the reason |
| L | `src/pages/Users.tsx:411,459-467` | The browser shows its own validation bubbles; an empty email reaches the server | `noValidate` + inline field errors |
| L | `src/pages/Register.tsx:94,115,135,156` | A field error stays after the user fixes it | Clear the error on change (as `Profile.tsx:129` does) |
| L | `src/App.tsx:193`, `src/auth/RoleGuard.tsx:31` | Unknown URLs and pages the role can't open silently land on Home | A "Page not found" / "No access" `EmptyState` |
| L | `src/pages/Profile.tsx:412-417,503-508,659-730` | The primary button comes before Cancel; the Slack card has 3 filled buttons | Cancel first; secondary actions as outline buttons |
| L | `src/components/dashboard/NetIncomeCard.tsx:81` | The chart values are in a hover tooltip only | A visually hidden table or a summary label |
| L | `src/pages/Login.tsx` | A signed-in user who opens `/login` sees the form | Redirect when `ready && user` |
| L | `src/App.tsx:143-145`, `src/index.css:752,760` | The Toaster uses `!important` and raw hex; the auth blob uses indigo | A component class in zinc/sky |

### B. Jobs, resume, job apply runs

| Sev | Where | Problem | Fix |
|---|---|---|---|
| H | `src/components/jobApplies/JobInfoPanel.tsx:99-104,200-210` (+ `BucketJobs.tsx:117`, `JobApplyRun.tsx:1176`) | The panel tracks `dirty`, but Escape, the X and switching rows discard edits without asking | `useModalDiscardGuard` / the page-level `useDiscardGuard` |
| H | `src/pages/JobApplyRun.tsx:478-481,639-641,679-681` | Bulk mark, tailor all and cancel tailoring close their confirm before the request runs; a failure leaves nothing to retry | `useConfirmDialog({ action })` as in `StepTable.tsx:238-250` |
| H | `src/pages/JobApplyRun.tsx:594` | A failed dry-run count turns into `{queued: 0}`, so the dialog says "Nothing to tailor" | Keep the error; show `InlineError` + Retry; disable confirm |
| M | `src/pages/JobApplyRun.tsx:735,800` | "Cancel run" stops a running check or scoring run with one click, with no confirm and no "Cancelling…" | Confirm + `Button busy busyLabel="Cancelling…"` |
| M | `src/components/jobs/StepTable.tsx:333` | "Cancel tailoring" cancels across every run of the day with no confirm | A confirm that states the count |
| M | `src/components/jobApplies/ApplyWorkflow.tsx:124-186` | The cards run Export → Tailor → Apply, but exporting first leaves out untailored jobs, so users export twice; the cards' 1/2/3 sits inside StepTrack's ①②③ | Order Tailor → Export → Apply; no numbers on the cards |
| M | `src/pages/JobApplyRun.tsx` (1433 lines) | 7 regions stacked before the first row, 5 ways to tailor, 10 columns with per-profile sub-rows, no single next action | One primary CTA, a collapsible Filters area, split the file into components |
| M | `src/components/jobApplies/Suggestions.tsx:236-240` | The per-profile Tailor button shows no busy state; a second click is dropped silently | `Button busy busyLabel="Tailoring…"` |
| M | `src/components/jobApplies/Suggestions.tsx:309-313` | Re-tailor replaces a finished resume (a paid AI call) with no confirm | Confirm, or at least a busy state + a result toast |
| M | `src/pages/Resume.tsx:513-523` | A long pasted JD is lost when the user navigates away before queueing | T1 leave guard, or a sessionStorage draft |
| M | `src/components/jobApplies/JobInfoPanel.tsx:103` + `BucketJobs.tsx:82` | Below `lg` the panel renders above the list with `preventScroll`, so opening a job lower down shows nothing | `scrollIntoView` below `lg`, or a SidePanel |
| M | `src/components/jobApplies/Suggestions.tsx:321`, `src/pages/Generated.tsx:613-618,792-805` | Raw backend and LLM error strings are shown to users | `friendlyMessage` + a "Details" disclosure |
| M | `src/pages/JobApplyRun.tsx:1045-1056` | Loading and empty are plain `<p>` text: layout jumps, no Clear filters | `SkeletonTable` / `EmptyState` + Clear filters |
| L | `src/pages/Generated.tsx:577` | `onClick` on `<tr>` | A stretched button in the Company cell |
| L | `src/components/jobs/DaysOverview.tsx:28` | `onClick` on `<tr>` duplicates the Link | Stretch the Link over the row |
| L | `src/components/bids/FocusReview.tsx:3,352` | Imports `react-hot-toast` directly | `notify.dismiss` |
| L | `src/components/jobs/StepTable.tsx:443` | Whether a score passes the minimum is shown only by green bold text | An icon, sr-only text or a badge |
| L | `src/components/jobApplies/JobInfoPanel.tsx:375-376` | "Remove for everyone" uses the primary style | `btn-danger` |
| L | `src/pages/JobApplyRun.tsx:262,342,376,654` | "Could not" mixed with "Couldn't"; a question inside a toast | Use the house copy |
| L | Suggestions, PromptCell, JobRoleMarks, JobSidePanel, bids/Kbd | `text-[10/11/15px]`; violet outside `badge-role` | Scale tokens; sky/amber |

### C. Interviews

| Sev | Where | Problem | Fix |
|---|---|---|---|
| H | `src/components/interview/InterviewPanel.tsx:202,262` (`InterviewForm.tsx:102`) | Cancel skips the SidePanel `dirty` guard, so a half-typed interview or round is lost | Route it through `cancelLabel` / the guarded footer Cancel |
| M | `src/components/interview/ApplicationFields.tsx:54,105` | A failed profiles request shows "Loading profiles…" forever and Create stays disabled | `InlineError` + Retry |
| M | `src/components/interview/EvaluationCard.tsx:158-160,205` | One failed poll stops polling and the card spins on "Evaluating…" forever | An error + Retry when `error && pending`, or backoff |
| M | `src/pages/InterviewFocus.tsx:526-538` | The final notes save on unmount fails silently; the last 800 ms are lost when the tab closes | A retry toast + a `pagehide` flush |
| M | `src/components/interview/InterviewForm.tsx:99-107` | Submit is disabled and the reason sits in a muted footer line far from the fields | Keep it enabled; per-field errors; focus the first invalid field |
| M | `src/pages/interviews/NeedsInput.tsx:30,44` | A late panel pushes the list down under the cursor | `SlotSkeleton`, or render it below |
| M | `src/pages/interviews/CalendarWeek.tsx:133`, `CalendarMonth.tsx:61-63` | Event labels don't include the day, so screen-reader users can't tell when an event is | Weekday + date in the `aria-label` |
| M | `src/pages/InterviewFocus.tsx:290,455,562,588`, `InterviewPanel.tsx:206` | "Stage" and "round" are used for the same thing | "Round" for entries, "stage" for the type |
| M | `src/pages/interviews/InterviewsCalendar.tsx:95-98` | An empty calendar with filters on says "No rounds this week" and offers no Clear filters | Pass `filtersActive` / `onClearFilters` as the list does |
| M | `src/components/InterviewTabs.tsx:7-9`, `src/App.tsx:167-168` | `/interviews/callers/list` is the Manage directory; the switcher disappears; `/interview/:id` has no sidebar | Rename to `/callers/manage` (+ a redirect); label "Open full screen" |
| L | `src/pages/InterviewFocus.tsx:201` | Back always goes to Self interviews and filters are lost | Carry `from` in location state |
| L | `src/pages/interviews/RoundTrail.tsx:23-27` | Status dots are colour-only; the status is in `title` only | A glyph or icon per status |
| L | `src/pages/interviews/CallersDirectory.tsx:63,228-235` | An overview error looks like "—"; Delete silently disappears | `InlineError` + Retry |
| L | `src/lib/callerColors.ts:4,15` | Indigo, and the caller hues overlap the status colours | Write the exception into §2; mark rejected with an icon, not a red edge |
| L | `src/components/interview/ApplicationQuestions.tsx:107,121` | The sr-only Copy button is invisible when focused | `focus:not-sr-only` |
| L | `src/components/interview/LiveSessionReview.tsx:20,76-79` | "1 questions"; a live session never refreshes | Fix the plural; poll while live |
| L | `src/pages/interviews/CallerTeamsPanel.tsx:26` | Raw Slack error codes are shown | Map them to human text |
| L | `src/pages/interviews/CalendarWeek.tsx:59-60` | Between 640 and 800 px the week grid scrolls both ways | Agenda layout below `md` |
| L | `src/pages/interviews/InterviewTotals.tsx:29` | Totals (and their filter shortcuts) vanish on error | A compact error + Retry |

### D. Accounts, transactions, statistics, plans, bidders, leaderboard

| Sev | Where | Problem | Fix |
|---|---|---|---|
| H | `src/pages/AccountEdit.tsx:391-399`, `src/components/report/GoalGrid.tsx:89-97` | Unsaved prompts and goals are protected only by `beforeunload`; in-app links lose them | T1 leave guard |
| H | `src/pages/SharedPrompts.tsx:41-145` | Three long prompt editors with no dirty tracking at all | An Unsaved/Saved status + the T1 guard |
| M | `src/pages/Accounts.tsx:455-473,634-638` | Sorting covers only the current page but looks global | Server-side sort, or disable sorting when there are several pages |
| M | `src/pages/Accounts.tsx:298-337,664-681` | 12 number columns are left-aligned without `tabular-nums`; key details are tooltip-only | `text-right tabular-nums`; visible sub-lines |
| M | `src/pages/Accounts.tsx:704-709` | Clicking the `<tr>` navigates, even while selecting text to copy | Stretch the name Link |
| M | `src/components/stats/ConversionTab.tsx:41-43` | 7–8 numbers in one sentence | StatTiles with the rate as the headline |
| M | `src/components/stats/RateTable.tsx:29-62`, `ConversionTable.tsx:156-157`, `InterviewStatsTab.tsx:184-192` | Numbers left-aligned, no `table-head`, you-vs-team shown by colour only | `text-right`, `table-head`, ▲/▼ glyphs |
| M | `src/components/stats/ConversionTable.tsx:53-66` | The verdict is in an `aria-hidden` bar colour only | sr-only text or the `Arrow` component |
| M | `src/lib/leaderboardUI.tsx:13-16` | 0→7 shows "▲100 %"; a rate change shows as relative % | "new" when the previous value is 0; points for rates |
| M | `src/pages/Leaderboard.tsx:33-37,76-86` | A range switch blanks the page; the error has no Retry and no dark style | `keepPreviousData` + skeleton + `ErrorState` |
| M | `src/lib/leaderboardUI.tsx:105-106` | The sparkline uses raw hex, has no dark variant and no legend, and its tooltip shows raw keys | `seriesColors(dark)`, series `name`s |
| M | `src/lib/leaderboardUI.tsx:67` | Blue is used for 60–99 % of target with no explained meaning | Neutral text; amber-700/300 below 60 % |
| M | `src/components/profiles/ProfileMetricsPanel.tsx:250-327` | Round-type colours reuse the bids colours; the aria-label promises table columns that don't exist | Add the columns or change the label; give round types their own colours |
| M | `src/pages/Transactions.tsx:541-547,707-714` | Notes are never shown, and they can't be read at all on locked rows | Show notes under the description |
| L | Leaderboard, `insights/compareParts.tsx`, `report/GoalDoneFields.tsx` | `text-[10/11px]`; 11 px `text-emerald-600` is below AA | `text-micro` / `text-xs`; emerald-700 |
| L | `src/pages/Leaderboard.tsx:41,292,312` | Title Case, "Canceled-3", a hidden tie cycle, non-qualifiers numbered | Sentence case, "3 canceled", list the tied people |
| L | `src/components/report/ProgressMetric.tsx:36,41` | Animates `width` with `transition-all` and no reduced-motion path; invalid progressbar when the goal is 0 | `scaleX` + `motion-safe`; drop the role when the goal is 0 |
| L | `src/components/stats/RangeBar.tsx`, `bidders/TeamWeekTable.tsx`, `bidders/DayPanel.tsx:312` | Dead code (RangeBar, TeamWeekTable default export); a leftover `stopPropagation` | Delete |
| L | `src/components/statistics/AiUsageCard.tsx:46,318` | Blue for OpenAI; the copy says "click a row", but only the name button expands it | sky-600/700; "Open a name…" |
| L | `src/pages/Accounts.tsx:760` | The pager unmounts after an error | Keep it mounted with `loading` |

## Totals

| Area | H | M | L |
|---|---|---|---|
| Shell, auth, admin | 2 | 10 | 7 |
| Jobs and resume | 3 | 10 | 7 |
| Interviews | 1 | 9 | 9 |
| Accounts and stats | 2 | 12 | 6 |
| **Total (78)** | **8** | **41** | **29** |
