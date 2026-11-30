# Week plan: self bids by location, typed per day

**Size:** small change (app editor + one backend rule).

## Why
The admin publishes self bids **per day** (team grid: "Bids / day" + "Sat extra"). The person then splits them by
location in the week editor, but those boxes take a **week total**. Athen typed 200 (per day) into US: the week became
US 200 of 1,100, so his days showed US 37 + 163 "other". Justin hit the same thing (US 1,000 of 1,100). 4 of 6 people
have every live profile in one location, so the split can only ever be "all of it".

## Goals
- Location boxes in the week editor are **per day**, the same unit as the admin's grid. Typing the daily total into
  the one location you have gives exactly the daily total per day.
- People whose live profiles are all in one location see no boxes: that location is the whole total.
- An admin changing a total keeps a fully assigned split fully assigned.

## Non-goals
- No change to how a day's targets are worked out from the week (`day_targets`), to stored fields, or to the API shape.
- The admin's grid gets no location columns (option C, not chosen).

## Approaches
- **A. Per-day boxes (picked).** Same unit as the grid; small rounding, shown openly.
- B. Auto-fill single-location people, keep weekly boxes with a per-day preview for the rest. Two people still think in
  weekly numbers.
- C. Admin sets the split per day in the grid. More admin work; people can't adjust it.
The single-location part of B is folded into A (my call; easy to drop).

## Design
**Editor (`engineers_app/src/components/report/WeekPanel.tsx`, "Self bids by region"):**
- Each location box reads "US / day" etc. Shown value = that location's Mon-Fri day target worked out from the saved
  week, as the server does it (`_split` + Saturday share, mirrored in `src/lib/reportWeek.ts`).
- Typed per-day `d` → stored week amount `round(T * d / D)`, where `T` = week self total, `D` = self per day (Mon-Fri,
  as the grid shows it). When the per-day boxes add up exactly to `D`, the last location gets `T - the others`, so the
  week adds up exactly (no false "more than the total").
- Under the boxes: "Week: US 1,100 · other 0" so the stored numbers are visible.
- Over: "N / day more than the daily total" (blocks Save, as today). Under, with every profile in US/EU/LATAM: the
  existing amber warning, now in per-day words ("37 / day not in any region").
- All live profiles in one location: no boxes; a line "All 200 / day count as US". On save the week's location =
  `T` (others 0).

**Server (`engineers_backend/app/routers/weekly_plans.py`, `put_team_week`):**
- Today: a split over the new total is cleared; otherwise kept as is. New: if the stored split added up exactly to
  the old total, scale it to the new total (largest remainder to the biggest location so it adds up exactly).
  A partial split is kept as today; over the new total is still cleared.

## Tests
- App: per-day round trip (200 of 200 → week 1,100 → shows 200; 100 of 200 → 550 → 100); 67/67/66 adds up to `T`;
  one-location person sees no boxes and saves location = total; over / under messages.
- Backend: admin raises 1,100 → 1,200 on a fully assigned US split → US 1,200; on a 600/300 partial split → kept;
  lowered below the split → cleared (as today).

## Data
- Athen's week of Nov 30 fixed directly: US 200 → 1,100 (user, 2026-11-30).
