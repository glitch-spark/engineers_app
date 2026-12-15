# Bids: a Performance tab, and a UX pass over all four tabs

Date: 2026-12-15 · Repos: `engineers_app` (SPA), `engineers_backend` (API)
Supersedes parts of `2026-11-16-bidders-page-redesign-design.md` (decision T2, the Week/Performance lens) and closes
finding F8 of `2026-11-16-bidders-ux-audit.md`.

## Intent

Own applies are the only work on the Bids page with no performance read. Every bidder has one — bids, Days at 50+,
interviews per 100, approval, cost per interview — while the person's own profiles get a counts grid and nothing else.
The user wants to see **their own profiles ranked against their bidders in one list**, so "am I doing better or worse
than the people I pay?" is answerable at a glance.

Today that read lives behind a `Week | Performance` switch inside the Bidders tab, where it is easy to miss and
where own bids can never appear. Promoting it to a tab of its own makes room for both.

## Goals

- A fourth top-level tab: **Bidders · My bids · Performance · Pay**.
- Performance lists **bidders and the owner's own profiles in one sorted table**, ranked together.
- The Bidders tab becomes the Week table only; the lens switch retires.
- Six UX findings fixed across all four tabs (below).

## Non-goals

- Changing how any number is counted. Bids stay approved + pending; pay stays approved × rate.
- Pay for own applies. There is no rate on an own profile and none is invented.
- Touching the review overlay, the bidder view, the day panel or the self panel.
- "Mark paid", payment records (still out, as in the Nov 16 spec).

## Anti-goals

Things that would make this a failure even if it shipped:

- A merged table that reads as if the owner's profiles were paid staff — blank money columns must read as
  "not applicable", never as zero or free.
- A Performance tab that is slower to open than the lens it replaces. It must reuse the request the page already makes.
- Losing the ability to see one's own daily counts. My bids stays exactly what it is.

## Constraints

- `/bids/performance` already returns **both** `bidders` and `selfRows` in one response. Any design that adds a
  request is wrong.
- Bidder rows and self rows are **not the same shape**. A self profile has no rate, no approval workflow and no pay,
  so Approval, Cost per interview and Pay cannot be computed for it.
- Days at 50+ and interviews per 100 cannot be derived in the SPA: in month mode the app receives per-column sums,
  not daily counts. The server must compute them.
- The two bidder tables have a **sticky first column**, which creates a containing block. A stretched-link `::after`
  cannot cover the row, so "make the row a proper link" is not available (confirmed on `TeamTable` last week).
- Project rules: Modern Web Guidance for any markup/CSS change; shared primitives only (`Button`, `Select`,
  `EmptyState`, `ErrorState`, `FilterField`, the `src/index.css` component classes); every light class has a `dark:`
  pair; three states (loading / error / empty) per data view; sentence case; 150–300 ms motion honouring
  `prefers-reduced-motion`.
- Dev box has 4 GB RAM shared with a production database: run only the test files a change touches.

## Approaches

**1 — merge the rows in the app (chosen).** The server adds the missing performance numbers to each self profile row.
The SPA concatenates `bidders` and `selfRows` into one list carrying a `kind` flag, sorts it as one, and renders one
table. No new request, no change to a shipped response shape, and the sorting already happens client-side today.

**2 — merge on the server.** A new `rows` array with a `kind` discriminator, rendered dumbly by the SPA. Cleaner
client, but it changes a response other screens read, and ships the same rows twice during any transition. Rejected:
too much surface for one table.

**3 — two stacked tables, one per kind.** No blank cells and each table honest about its own columns. Rejected by the
user in favour of a single ranked list: the point is comparing self against bidders, which two tables cannot do.

## The design

### 1. Tabs

`TABS` in `pages/Bidders.tsx` gains `{ key: 'performance', label: 'Performance' }` between `mine` and `pay`.
`BidsSection` gains `'performance'`. The URL key stays `section`; `section=performance` is the new value.

The Bidders tab loses its `View` switch. `lens`, `lensFromUrl` and `lensPatch` are deleted, and `lens` joins the
legacy keys that `sectionPatch` and Clear strip from the URL, so an old `?lens=performance` link does not leave a dead
param behind. An old link carrying it opens the Bidders tab (Week); it does **not** redirect to the new tab —
`lens` was a table view, not a tab, and silently moving someone to a different tab is worse than ignoring a stale key.

### 2. The merged row

A new pure module, `src/lib/perfRows.ts`:

```ts
export type PerfKind = 'bidder' | 'self';
export type PerfRow = { kind: PerfKind; key: string; … };
export function perfRows(data: BidPerformance, viewerId: string | undefined): PerfRow[];
```

`perfRows` maps each `BidPerformanceRow` to `{ kind: 'bidder' }` and each `SelfBidProfileRow` of each `SelfBidRow` to
`{ kind: 'self' }`, then returns one array. Sorting stays in the table component, over the merged array, so a self row
can sit above or below a bidder — that is the point of the chosen approach.

**Naming.** A bidder row reads `Ana · Dev-A` (bidder · profile) today. A self row reads:

- `You · Alpha` when the row's owner is the signed-in user;
- `Pedro · Alpha` when an admin is looking at another owner's team;
- under All owners, the existing Owner column carries the owner and the row reads `Alpha`.

This matches the convention already in `MyBidsTab`/`openMine`, where the owner is named only when it is not the viewer.

**Granularity.** One row per own profile, never one summed "You" row. A bidder row is a bidder·profile pair, so a
profile is the like-for-like unit; a summed row would compare one person's whole output against one bidder's single
profile.

**Blank cells.** Approval, Cost per interview and Pay render `—` for a self row, the same em dash the table already
uses for a bidder with no data, with an `aria-label` of "not applicable" on the cell. Never `0`, never `$0`, never
blank: a zero in an approval column reads as "approved nothing".

### 3. Server: self rows gain performance numbers

`_self_rows` in `app/routers/bids.py` already holds `by_profile: {profile id: [counts per column]}` built from
`counts: {(profile id, date): n}` — daily counts per profile. Each profile dict gains, computed from that profile's
own `{date: n}` slice with the helpers already in `app/bids/performance.py`:

| Field | Source |
|---|---|
| `longestStreak`, `currentStreak`, `hitDays`, `weekdays` | `streaks(mine, first, end_day, today)` |
| `hitRate` | `_ratio(hitDays, weekdays, 3)` |
| `per100` | `_ratio(interviews * 100, total, 2)` when `total >= MIN_BIDS_FOR_RATE`, else `null` |
| `change` | `_ratio(total - prev_total, prev_total, 3)` over the previous period |
| `lastBidAt` | newest self `Bid.firstAt` for that profile |
| `region` | already added 2026-12-14 |

`first` for a self profile is the period start bounded by the account's `createdAt` and the records start, matching
the bidder rule, so a profile created mid-period is not scored on days it could not bid.

The SPA type `SelfBidProfileRow` gains the same fields, all optional (`?`), so an older server degrades to `—` rather
than breaking.

### 4. The Performance table

`BiddersPerformanceTable` is renamed `PerformanceTable` and takes `PerfRow[]`. Columns are unchanged:

```
Who              Bids  Days 50+  Interviews (per 100)  Approval  Cost per interview  Last bid   ⋯
Ana · Dev-A       158      3        4 (2.53)             96%       $1.20              Dec 12     ⋯
Raj · Dev-B       240      5        3 (1.25)             91%       $2.80              Dec 13     ⋯
You · Alpha        45      0        2 (4.44)              —          —                Dec 13
Total             443      —        9 (2.03)             94%       $2.11
```

- The first column header changes from `Bidder` to `Who`, because it now names two kinds of thing.
- A self row has **no ⋯ menu** (nothing to archive, invite or re-rate) — the cell renders empty.
- A self row's name opens that profile (`/accounts/:id`); a bidder row's name opens the bidder, as today.

**The Total row** sums every row shown, both kinds, and says so: the label reads `Total · bidders + your profiles`
when at least one self row is present, plain `Total` otherwise. Approval and Cost per interview in the Total stay
**bidder-only** (they are money and review facts about paid work) and the cell carries a `title`-free footnote line
`bidders only`, so the total never implies the owner's unpaid applies were approved or cost anything.

The platform-comparison card (`BiddersBand` + `/bids/insights`) moves from `BiddersOverview` to the Performance tab
unchanged, still folded to one line.

### 5. The six UX fixes

| # | Finding | Fix |
|---|---|---|
| 1 | Clickable `<tr>` (`BiddersWeekTable.tsx:140`, `BiddersPerformanceTable.tsx:91`, `HistoryTab.tsx:48`) breaks the project's own rule and gives mouse and keyboard two different models | Delete the row `onClick` and `cursor-pointer`. The name `<button>` stays and is the only way in. The `stopPropagation` on the ⋯ cell goes with it. A stretched link is **not** available here (sticky column, see Constraints) |
| 2 | 9–13 column tables scroll sideways on a phone | Mark the scroller a focusable region: `role="region"`, `aria-label`, `tabIndex={0}` on the `table-wrap`, so a keyboard can reach the scroll. Add `scroll-snap` on the first column edge. Do **not** hide columns: the user asked for the comparison, and a hidden column is a lie about the ranking |
| 3 | Meaning hides in `title` hover (audit F8) | The per-100 comparison arrow gains a visible `sr-only`-paired text and the card's legend line states the platform average once, in text, above the table. Touch has no hover |
| 4 | Money formatted two ways (`$1` in Performance, `$9.48` in Pay) | One format: `usd()` with cents, everywhere. `dollars()` in `BiddersPerformanceTable` is deleted |
| 5 | Pay rows are sentences (`158 approved × $0.06 = $9.48`), so amounts cannot be scanned | Make the week block a real `<table>`: Bidder · Approved · Rate · Pay, right-aligned `tabular-nums`, with the existing per-week Total as its `<tfoot>`. The pending warning stays as a row beneath its bidder |
| 6 | My bids: the profile name is only clickable in a single pay week, inert and unexplained otherwise | Render the plain name with a one-line note under the table — "Pick a single pay week to open a profile's bids" — shown only when the period is not one pay week |

### 6. What the user sees on first load

Nothing changes for an existing link except the missing lens switch. `section=performance` is a new value only
reachable by clicking the tab. Default tab stays Bidders, default period stays This pay week.

## What is left to the builder

- Exact Tailwind for the Total row's `bidders only` footnote (follow the existing `text-micro text-muted` pattern).
- Whether `perfRows` lives in `src/lib/perfRows.ts` or joins `bidderPage.ts` — new module preferred, it has its own
  tests.
- Test placement: pure merge/sort logic as `node --test` where it has no DOM, vitest + jsdom for the tables.

## Open risk

18 of 131 production profiles have **no region**, and own profiles with no self bids in a period simply do not appear
as rows (they are absent from `by_profile`). A person whose profiles were all idle sees no self rows in Performance
and may read that as a bug rather than as "you placed no bids". The empty case is handled by the table's existing
empty state, which says what period it is about.
