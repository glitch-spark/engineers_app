# UI/UX guidelines — one consistent experience across the app

These rules keep every page of the app looking and behaving the same. They sit on top of Google Chrome's
**Modern Web Guidance** (`.claude/skills/modern-web-guidance/`, see `CLAUDE.md` Rule 1): the guidance says *how* to
use the platform, this file says *which* of our shared pieces to use. When a rule here and a page disagree, the page
is wrong.

## 1. Shared building blocks (use these, don't hand-roll)

| Need | Use | Where |
|---|---|---|
| Any button | `<Button variant size busy busyLabel icon>` or the `btn*` classes | `src/components/Button.tsx`, `src/index.css` |
| Inline busy indicator | `<Spinner size>` (decorative, `aria-hidden`) | `src/components/Spinner.tsx` |
| Async click handler | `const { run, pending } = useAsyncAction(fn, { success, error })` | `src/lib/useAsyncAction.ts` |
| Ask before doing something | `const [confirm, confirmDialog] = useConfirmDialog()` | `src/components/useConfirmDialog.tsx` |
| Loading / error / empty | `LoadingState`, `ErrorState`, `EmptyState`, `TableStateRow` | `src/components/states.tsx` |
| Skeletons | `SkeletonText`, `SkeletonTable`, `SkeletonCard` (sized like the final content) | `src/components/LoadingSpinner.tsx` |
| Dialog | `Modal` (short forms, details), `ConfirmDialog` (via `useConfirmDialog`) | `src/components/` |
| Record details / edit | `SidePanel` (`dirty` asks before discarding, `busy` blocks closing mid-save) | `src/components/SidePanel.tsx` |
| Page title row | `PageHeader` (title, back link, actions) | `src/components/PageHeader.tsx` |
| Toasts | `notify.success/error/info/warn/promise`, `notify.action(msg, label, onAction, { id, duration })` (one action, stays until used; the action dismisses it), `notify.link(msg, label, href, opts)`, `notify.dismiss(id)` — never `react-hot-toast` directly. Inline error text: `friendlyMessage(err, fallback)`. A persistent action toast is outside an open dialog, so keyboard users reach it after closing the dialog | `src/lib/notify.ts` |
| Dates | `formatDate`, `formatDateTime` | `src/lib/dates.ts` |
| Tabs / two-to-four options | `Tabs` / `Segmented` | `src/components/` |
| Menus | `ActionMenu` (keyboard: focus moves in, arrows, Escape returns focus). `busy` on the menu: an action started from it is running (spinner on the trigger); `busy` / `disabled` on an item | `src/components/ActionMenu.tsx` |
| Failed read in a line | `InlineError title error onRetry retrying role` (`status` for a to-do block); `ErrorState` also takes `retrying`, `action` (e.g. Sign out) and `compact`; `TableStateRow` takes `retrying`, `errorTitle`, `skeletonRows` | `src/components/states.tsx` |
| Refetch indicator | `RefreshSpinner` (small spinner for a toolbar, announced once); dim the old data with the `refresh-region` class + `aria-busy` | `src/components/states.tsx`, `src/index.css` |
| A late block's place | `SlotSkeleton label` keeps one line of height while it loads | `src/components/states.tsx` |
| Week navigator | `WeekStepper label onPrev onNext canNext onThisWeek loading` (arrows stay focusable while `loading`) | `src/components/WeekStepper.tsx` |
| Avatar | `Avatar` / `NameWithAvatar` | `src/components/NameWithAvatar.tsx` |
| Dialog props | `Modal`: `busy`, `footer`, `initialFocus`, `fallbackFocus`. `SidePanel`: `dirty`, `busy`, `cancelLabel` (a footer Cancel that goes through the same dirty guard as the X; `cancelSize="sm"` next to `btn-sm` buttons), `footer` (a node, or a function receiving that Cancel button), `flushTop` (starts at the screen top, no top bar) | `src/components/` |
| Form dialog that guards typed work | `const [requestClose, discardDialog] = useModalDiscardGuard(dirty, close, { open, busy })`: pass `requestClose` to `Modal onClose` and Cancel | `src/components/useModalDiscardGuard.tsx` (the Jobs panel's page-level guard is `jobScraper/useDiscardGuard`) |
| Confirm options | `useConfirmDialog` returns `[confirm, dialog, dismiss]`; options `action` (what keeps it open and busy and shows a failure), `tone`, `fallbackFocus`, `disabledReason` | `src/components/useConfirmDialog.tsx` |
| Control props | `Segmented`: `size`, `disabled`, `hideLabel`; `Switch`: `disabled`, `hideLabel`; `Select`: `invalid`; `CountrySelect`: `disabled`; `MultiSelect`: `unknownLabel`; `Pagination`: `loading` (keep it mounted while the next page loads, also after a failure) | `src/components/` |
| Unsaved work on a page | `useUnsavedGuard(dirty)`: warns on tab close/reload **and** asks "Leave without saving?" before any in-app link to another page (one app-wide `useBlocker` in `LeaveGuardProvider`, mounted in `main.tsx`; needs the data router). Query-string changes aren't blocked: guard in-page discards with `useModalDiscardGuard` / `SidePanel dirty`, or pass `{ query: true }` when the query string says what is being edited (Plans): Back, Forward and links then ask too, and a move after a save passes with the state `SAVED` | `src/components/LeaveGuard.tsx` |
| One save for a page of parts | `ProfileSaveProvider` around the page, `useSaveSection(id, { label, dirty, error, save, discard })` in each part: one bar names the unsaved parts, saves them one after another, names the ones that failed, and guards leaving. `save` rejects on failure and shows nothing itself | `src/components/profiles/ProfileSave.tsx` |
| Raw server or AI error text | `ErrorDetails`: a plain message, the raw text only inside a native "Details" disclosure (never as the main message) | `src/components/jobApplies/ErrorDetails.tsx` |
| Missing or off-limits page | `NotFound` (`kind="missing"` for unknown URLs, `"denied"` from `RoleGuard`) — never a silent redirect to Home | `src/components/NotFound.tsx` |
| Menu below md | `MobileNav` (modal `<dialog>` drawer, labels visible) opened from the Topbar menu button; at md+ the `Sidebar`. Both render `NavSections` | `src/components/MobileNav.tsx`, `Sidebar.tsx` |
| Kept data after `keepPreviousData` | New pages use `useDataFor(key, data)` to tie data to the asked key (older pages tag the response; don't copy that). It says whether `data` answers the asked key. Show the error state when a request failed and it doesn't: never last week's data under this week's label | `src/lib/useDataFor.ts` |

The component classes in `src/index.css` live in `@layer components`, so a Tailwind utility on the same element
(`input w-24`, `btn-icon text-red-600`) always wins. Never use `!important` utilities to fight a component class.

## 2. Colour and theme

- Violet is allowed for the job-role tag only (`badge-role`).
- Caller colours (`src/lib/callerColors.ts`) are the one other exception: a per-person hue on calendar chips, always
  shown with the caller's initials/name, never as a status. Status on those chips is an icon or text, not a red edge.
- Neutrals are **zinc**; the accent is **sky**. Status only: emerald (good/done), amber (warning/pending),
  red (error/destructive). Do not use `gray-*`, `slate-*`, `blue-*`, `indigo-*` or raw hex colours in components.
- Every light colour class has a `dark:` partner. The primary button inverts in dark mode (light fill, dark text).
- Status is never colour-only: pair it with text or an icon (badges: `badge-neutral|success|warning|danger|info`).
- Body text is at least `text-zinc-600` on white (`dark:text-zinc-400` on dark); `text-zinc-400` is for disabled or
  decorative text only. Amber text uses `text-amber-700` (`dark:text-amber-300`), not `-600`.

## 3. Type and copy

- Page title: `PageHeader` only (`page-title`). Section: `section-title`. Card: `card-title`. Labels: `form-label`.
  Help text: `hint`. Use the Tailwind scale (`text-xs`…`text-2xl`, `text-micro` for 11 px); no `text-[13px]`. The
  scale is in rem (tailwind.config.cjs), so the reader's browser font size scales the whole app.
- **Sentence case** everywhere: titles, buttons, labels, menu items, column headers ("Change password", not
  "Change Password"). Table headers are written in sentence case in code; CSS uppercases `thead`.
- One verb per action: **Delete** destroys a record, **Remove** takes something out of a list, **Cancel** abandons
  a form, **Close** dismisses a view. Create actions on list pages are **"New <thing>"** with a `Plus` icon;
  adding an existing item to a collection is **"Add <thing>"**.
- Busy labels are the verb + "…": "Saving…", "Deleting…", "Generating…", "Downloading…", "Importing…",
  "Signing in…". Never a generic "Working…" or "Please wait".
- Errors speak human: "Couldn't load interviews. Check your connection and try again." Never show HTTP status codes,
  stack traces or environment-variable names to users.
- Dates: `formatDate` → "Dec 11, 2026"; `formatDateTime` → "Dec 11, 2026, 9:57 AM". Date-only values
  (`YYYY-MM-DD`) are calendar days, never shifted by time zone.

## 4. Buttons

| Variant | Class | Use for |
|---|---|---|
| primary | `btn` | The one main action of a page, panel or dialog (Save, Create, Run). |
| accent | `btn-accent` | AI and copy actions in the job workflow (Write cover letter, Answer questions, Copy cover letter). |
| success | `btn-success` | Moving work forward a step (Tailor, Mark ready, Mark applied, Approve). |
| danger | `btn-danger` | The confirm button of a destructive action. |
| outline | `btn-outline` | Secondary actions: Cancel, Back, Download, Export, Edit. |
| icon | `btn-icon` | Icon-only actions; always `aria-label` + `title`. |

- Sizes: default in page headers and dialog footers; `btn-sm` inside cards, toolbars, tables and side panels.
- One filled (primary/accent/success/danger) button per group. Dialog and panel footers are right-aligned:
  **Cancel** (outline) first, then the primary action, labelled verb + noun ("Create interview", "Save changes",
  "Delete profile").
- Disabled buttons look disabled (50 % opacity, `not-allowed` cursor) — every variant, including `btn-outline`.
- A download is always an outline button, in tables and panels alike.

## 5. Waiting, loading, errors and empty results

**Actions (anything that awaits):**
- Wrap the handler in `useAsyncAction` (it blocks re-entry, keeps `pending`, reports failures through `notify.error`)
  and render the trigger with `busy={pending}` (disabled + spinner + `aria-busy`; the label swaps to `busyLabel`, so the button's width can change: don't put it where a neighbour would move under the cursor).
- Show feedback within 100 ms. If the action takes longer than ~2 s (AI, export, sync), also say what is happening
  ("Generating 3 resumes…") in the button or a `role="status"` line, or use `notify.promise`.
- A confirm dialog stays open with a busy confirm button until the request finishes; it closes on success and stays
  open (with the error) on failure. Escape, the backdrop and the X do not close a dialog while it is busy.
- Controls that save on change (selects, toggles, checkboxes): show the new value immediately, disable the control
  and show a small `Spinner` beside it while saving, revert and show an error if the save fails. Debounced autosave
  shows a `role="status"` line: "Saving…" → "Saved" → "Couldn't save — Retry".
- After an action removes the focused element (a deleted row, a closed menu), move focus somewhere sensible: the
  next row, the list heading, or the control that opened the menu.

**Data views:**
- First load: a skeleton shaped and sized like the final content (no layout jump), or `LoadingState` for small boxes.
- Refetch after a filter, page or week change: keep the previous data (`keepPreviousData: true`), dim it
  (`aria-busy` on the region) and show a small `Spinner` in the toolbar. Never unmount the toolbar or `Pagination`.
- Error: `ErrorState` with a human message and **Retry** (`mutate()`). A failed request must never render the empty
  state ("No users found") — that tells people their data is gone.
- Empty: `EmptyState` with a title, one helpful sentence and, when it makes sense, the create action. When filters are
  active say so ("No interviews match these filters") and offer **Clear filters**.
- Blocks that arrive late (alerts, comparison bands, "Needs attention") reserve their space or appear below the
  content the user is already reading — never push the page down under the cursor.

## 6. Dialogs, panels and menus

- `Modal` for short, focused tasks; `SidePanel` for viewing or editing a record next to the list; full pages for long
  multi-step work. Never stack more than two layers.
- Leaving a page with unsaved work is covered app-wide by `useUnsavedGuard(dirty)`: call it with the page's dirty
  flag, don't add another route blocker.
- Ask before discarding typed work: `SidePanel dirty` and, for `Modal` forms, `useModalDiscardGuard` (Escape, backdrop, X
  and Cancel all ask); never `window.confirm`. Use `cancelLabel` in a SidePanel instead of a hand-made Cancel.
- Focus moves into the dialog on open, stays trapped inside, Escape closes the top layer only, and focus returns to
  the control that opened it (or a sensible fallback if that control is gone).
- Menus (`ActionMenu`): focus the first item on open, arrow keys move, Escape closes the menu (not the dialog behind
  it) and returns focus to the trigger.
- Scroll containers inside dialogs and panels use `overscroll-contain`. Opening a dialog must not shift the page
  sideways (the scrollbar gutter stays reserved).

## 7. Motion

- Subtle and quick: 150 ms (hover, press), 200–250 ms (dialogs, menus, page content), 300 ms (side panels).
  Easing `cubic-bezier(0.22, 1, 0.36, 1)` (`--modal-ease`). Exits are shorter than entries.
- Animate `opacity` and `transform` (`translate`, `scale`) only; never `width`, `height`, `top`, `left`.
  `field-sizing`, `interpolate-size` and `@starting-style` are progressive enhancement (they degrade safely). For open/close of native elements prefer `@starting-style` + `transition-behavior: allow-discrete`
  (Modern Web Guidance: `animate-element-entry-exit`); `<details>` can animate with `interpolate-size`.
- `prefers-reduced-motion: reduce`: no movement or scaling (fades are fine), spinners slow down instead of stopping,
  and nothing waits for a `transitionend` that will never fire.
- Allowed ambient motion: spinners, skeleton pulse, the toast slide. No looping decoration inside the app.

## 8. Forms

- A real `<form onSubmit>` so Enter submits; custom Enter handlers check `e.nativeEvent.isComposing` (IME safety).
- Every field has a visible `<label className="form-label" htmlFor>`; hints and errors are linked with
  `aria-describedby`. Use `autocomplete` tokens (`username`, `current-password`, `new-password`, `email`, `tel`…),
  `inputMode` and `enterKeyHint` where they help.
- Validate after interaction (on blur or submit), not while the user is still typing the first time. Show the error
  under the field in `text-red-700 dark:text-red-400`, and keep the submit button enabled so people can see why.
- Text areas that hold long text grow with their content (`field-sizing: content` with a `max-h`).
- Number fields accept a leading "-" and empty input while typing; convert on submit.

## 9. Tables and lists

- `table-wrap` + `table-head` + `table-row`. Numbers right-aligned with tabular figures; header alignment matches the
  cells. Status as a badge, dates via `formatDate`.
- A row that opens something has a real `<button>`/`<a>` (stretched over the row), not `onClick` on `<tr>`.
- Row actions sit in the last column, right-aligned, in the same order on every row (empty slots keep their place).
- Long text: `truncate` + `title`, plus `reveal-on-focus` (needs a `reveal-scope` ancestor, e.g. the row, or it does nothing) for keyboard users; user-typed text that can contain long
  words gets `break-words` (`overflow-wrap: anywhere`).
- At 390 px the page never scrolls sideways: wide tables scroll inside `table-wrap` (which shows a scroll hint), the
  first column stays readable, filter bars wrap, touch targets are at least 24 × 24 px.

## 10. Accessibility checklist (every change)

- Icon-only buttons: `aria-label` (and `title` for mouse users). Decorative icons: `aria-hidden`.
- Visible focus on every interactive element; never remove the outline without a replacement. A ring replacement is
  solid `ring-sky-600 dark:ring-sky-400` (translucent rings fall under the 3:1 contrast WCAG 1.4.11 asks for).
- Async status changes are announced (`role="status"` / `aria-live="polite"`), errors with `role="alert"`.
- Keyboard: everything clickable is reachable and works with Enter/Space; Escape closes the top layer.

## 11. Before you open a PR

Run the change in the sandbox (or `npm run dev`) and check: 1440 px light, 1440 px dark, 390 px wide; DevTools
"Slow 4G" (loading states), a failing request (error state + Retry), an empty result (empty state), a double click
on every async button (one request), and one pass with the keyboard only.
