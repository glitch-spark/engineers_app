# Jobs: one page from scraped job to applied

Date: 2026-12-07 · Repos: engineers_app, engineers_backend · Prototype: https://claude.ai/artifact/BFkwXpUpRcw881dhu3TBum

## Why

Three sidebar pages do one job between them: **Job scraper** (review the day's jobs), **Auto apply** (score,
fixed resumes, tailoring) and **Tailor resume** (paste one job, generate). Users have to know which page does what,
switch pages, re-pick profiles, models and prompts on each, and copy/paste job descriptions from the scraper into the
Tailor form. The goal: a page a new user can use **without being taught**, with **no moving between pages**: one
streamlined process from scraped job to tailored resume to applied.

## Goals

- One page, **Jobs**, where every job (scraped, pasted, imported from a sheet) lives in one list and moves through
  four steps: **Review → Needs tailoring → Resumes ready → Applied**.
- Profiles, prompt, model and the minimum match are set **once** per user and used by every action.
- Fixed (uploaded) resumes are picked and scored automatically; tailoring only where no fixed resume is good enough.
- Applied status comes **only** from the Bid Track extension, shown automatically.
- No feature that exists today is lost; it moves into the page or behind a link.

## Non-goals

- Submitting applications automatically. Applying stays manual, captured by Bid Track.
- Changing scoring, extraction, tailoring prompts, the resume queue or the fixed-fork logic themselves.
- Changing the scraper itself, the master sheet, or the extension.
- A manual "mark applied" anywhere in the app.

## Anti-goals (a failure even if it works)

- A page that needs a walkthrough: unclear step names, two meanings of one word ("approve", "screening").
- Re-introducing per-action pickers (profile / model / prompt dialogs on every Tailor).
- Applied counts that disagree with the extension's numbers.
- A big-bang switch that breaks the daily flow; old pages must keep working until the new one matches them.

## Today (facts the design builds on)

- Scraper day page: team review (approve/skip) → "Start Job Applies (N approved)" → `/job-applies?day=`.
  Approve triggers one cached AI extraction per job (`extract_job`), shared with Auto apply.
- Auto apply run: rows from a scraper day (`_read_day`, stored description, no fetch) or a sheet → gates and buckets
  → rule-based scoring of uploaded resumes (`job_apply/scoring.py`) → fixed forks (`job_apply/fixed_forks.sync_row`)
  → tailoring via the shared queue (`resume_queue.enqueue_generation`). Runs expire after 7 days.
- Tailor resume: same queue, `source="generator"`, pasted JD, per-profile Template-Prompt in localStorage.
- Generated resumes: history of every resume (both sources), Q&A drawer, cover letters.
- Applied: `APPLIED_UI = false`, so mark-applied is hidden. Users apply with **Bid Track**; each capture is a `Bid`
  (`models/bid.py`) with `jobUrl`, and the profile in `accountId` (self bids) or via `Bidder.profileId` (bidder bids).
- Measured 2026-12-07 (prod, read-only): of 15,853 bids in 14 days, **12,259 (77%)** match a scraped job by
  `job_url_key(jobUrl)`. Unmatched bids are mostly jobs not from the scraper (aggregators like dice.com whose apply
  happens on another host).

## Approaches considered

- **A. One Jobs page, the job is the unit (chosen).** Merges the three pages; runs disappear from the UI. Biggest
  work, replaces the 1,450-line run page, and overturns two earlier decisions (below). Chosen because "no education,
  no moving around" only holds with one page.
- **B. Keep the pages, add shortcuts** (Tailor from the scraper panel, one shared picker). Medium, safe, but still
  three pages to learn.
- **C. Clean up names and duplicates only.** Small; does not give one process.

**Earlier decisions this overturns**, knowingly: app-reorganization spec 2026-11-14 (rejected hub pages; "Job Applies
stays a full page") and daily-jobs-flow spec 2026-12-03 (rejected a combined workspace for its rewrite risk). The
risk is handled by building alongside and switching over at parity (Rollout).

## Design

### The page

Route **`/jobs`**, sidebar item **Jobs** under Apply, replacing Auto apply, Job scraper and Tailor resume once live.
Layout (see prototype):

0. **Landing: days table** (`/jobs`), replacing the scraper's Days list: one row per scraped day with Scraped,
   1 To review (highlighted when > 0), 2 Needs tailoring, 3 Resumes ready, 4 Applied (steps 2–4 for my profiles),
   Skipped, and a **Review** / **Open** button. Clicking a day opens the day view (`/jobs/days/:day`) below, on the
   first step that has work (Review, else Needs tailoring, else Resumes ready). The day view has **← All days**;
   no dropdown day picker.
1. **Header:** title (Jobs · <day> in the day view), **+ Add job** (adds to today unless a day is open). Admins also get **Scraper ⚙**, which
   opens the existing scraper controls (run now, schedule, sites report, sheet settings) in a panel.
2. **Settings summary bar** (one line, read-only): "Working as 5 of 9 profiles · Resume Claude Haiku 5.5 · Prompt
   Auto-picked per job · Fixed resume if match ≥ 80 · **Change…**". Users have 7–9+ profiles, so no chips here.
   **Change…** opens a **My settings** drawer: profile list with search, All / None, one checkbox row per profile
   (name, location, "N uploaded" / "template only" / "N uploaded + template"); **Resume model** (default Claude
   Haiku 5.5, typical cost per resume from `/resume/models`); **Fixed resumes**: minimum match (default 80). No cover
   letter or application-question settings: those are manual, per job (AI usage). Saved server-side
per user, so it follows them across devices. Every action uses these; there is no per-action dialog.
   **One resume model list:** today Auto apply offers 3 models (`JOB_APPLIES_RESUME_MODELS`: GPT-6 Luna, Haiku 5.5,
   GPT-4o mini) and Tailor resume the full catalog; the Jobs page uses one list, the `resume` task catalog, default
   `RESUME_DEFAULT_MODEL` (Claude Haiku 5.5). Defaults stay Claude (`app/config.py`). Rows show at most 3 profile
   chips plus "+N more"; the side panel shows all.
3. **Step tabs** with counts: **1 Review · 2 Needs tailoring · 3 Resumes ready · 4 Applied**, each with a one-line hint.
4. **List** for the current step, highest match first; checkbox selection with a bulk bar; one primary action per
   row; a tab-wide action ("Approve all N", "Tailor all N").
5. **Side panel** (all tabs), opened by clicking a job.

### The one rule for profiles

For every selected profile and every approved job, independent of how the profile is set up:

1. Profile fails the job's gates (location, clearance, …) → **not eligible** chip, nothing else.
2. A tailored resume exists for this job + profile → use it (tailored always wins, as today).
3. Else best uploaded resume scores **≥ minimum match** → **Fixed · <score>** (the existing fork, unchanged).
4. Else → **needs tailoring** (shows "best fixed 72 < 80"); Tailor writes one with the profile's template.
   A profile with no template and no fixed resume above the minimum shows "no resume fits" and no Tailor button.

### Steps

| Step | Who | Shows | Actions |
|---|---|---|---|
| **1 Review** | Team-wide: one reviewer's decisions apply to everyone (as the scraper day page today) | The day's scraped jobs, flags (closed, clearance, hybrid, not SWE, possible duplicate), group-by-company | Approve, Skip, Undo, Approve/Skip all matching, edit facts |
| **2 Needs tailoring** | Per user | Approved jobs where at least one of my eligible profiles needs a resume; per-profile chips (Fixed 88 / fixed 72 < 80 / Tailoring…) | Tailor (row), Tailor selected, Tailor all |
| **3 Resumes ready** | Per user | Jobs where every eligible profile has a resume (fixed or tailored) and at least one of those profiles hasn't applied; **only not-yet-applied profiles are shown** | **Download** and **Export to sheet** as the two primary bulk actions (selected, or "all N"), Open posting, Q&A |
| **4 Applied** | Per user, read-only | Jobs where **any** of my profiles has a Bid Track capture matching the job link; **only applied profiles are shown** ("✓ Ana applied 2h ago · tailored") | Download, Export to sheet (re-export) |

Approving a job: extraction (existing) → scoring and fixed forks for **each user's** selected profiles → the job
lands in step 2, or straight in step 3 when fixed resumes cover every eligible profile. Per-user processing happens
for the reviewer at once and for other users when they open the page (see Backend).

A job a reviewer skips leaves steps 2–4 for everyone, as today.

**Steps 3 and 4 are per profile:** a job where Ana applied and Raj hasn't shows in **both** tabs: Applied with Ana's
chip only, Resumes ready with Raj's chip only. Each profile moves to Applied by itself when Bid Track records it.
The side panel always shows every profile.

**Hide for me:** side panel and bulk bar action on steps 2–3: drops a job for this user only (reuses the run row's
existing per-user `markedInvalid`), with Undo and a "Hidden" filter. Team approval replaces the run's screening
buckets: every team-approved job is scored as if included; gates still decide per-profile eligibility.

### Download and export (the old run page's Download / Export to sheet)

Both live in **Resumes ready** (and again in Applied), on the bulk bar and as tab-wide "all N" buttons, reusing
today's code unchanged: **Download** = the run page's folder download (`<Profile>/<Company>/Resume.pdf`, picked
folder or zip, `download-files` / `download-zip`); **Export to sheet** = `ExportSheetDialog` / `export-sheet`
("Apply · <date>" tab with job and resume links). Fixed and tailored resumes are exported alike (forks sit in the
row's tailored slot, as today). A job where only some eligible profiles have a resume is still in step 2; its
ready resumes can be downloaded from the side panel. Builder's call whether the bulk bar in step 2 also offers
"Download ready resumes". "Export checks" moves to the Review tab's overflow menu.

### Side panel (every tab)

Same panel, same facts on every tab; the lower part follows the step.

- **Always:** title, company, location, posted, source (scraped site / added by you / sheet), flags, link, match;
  **editable** company, title, location, link, description (the existing scraper JobPanel edit + undo, shared with
  the team). Editing the description after resumes exist offers **Re-score / Re-tailor**.
- **Review:** Approve / Skip.
- **Needs tailoring:** per profile: best fixed file + score, or the prompt that will be used; Tailor.
- **Resumes ready / Applied:** per profile resume (Fixed/Tailored badge, score, download, retry), **application
  questions** (the existing Generated Q&A + cover letter), extension status per profile.

### Add job (replaces the Tailor resume form)

**+ Add job** opens a dialog: job link, company (read from the link), description (optional when the link reads),
buttons **Add** and **Add & tailor now**. The job is **personal**: only the adder sees it. It is stored as a row in
the adder's run for the day (as sheet runs store rows today), **not** as a team `ScrapedJob`, skips Review, and
follows the one rule. If the link can't be read, the description is required, so "Add & tailor now" never waits.
Resumes tailored for added jobs **count as bids at creation** (`countsAsBid` unset, like the Tailor resume page
today), so stats don't drop when that page goes. A second tab in the dialog, **Import sheet**, keeps today's Google Sheet /
.xlsx / .csv source (sheet preview + import) as the **backup** path; imported jobs are treated like added jobs (personal; scraped-job bid counting, like Auto apply today).

### Applied from Bid Track

New read: for the jobs on screen, find `Bid` records whose `job_url_key(jobUrl)` **or** `job_url_key(postingUrl)`
equals the job's url key (77% of bids match by link alone; a company + title fallback is a later add if jobs that
were applied to keep sitting in Resumes ready), status
`pending` or `approved` (rejected bids don't count), and resolve the profile (self bid: `accountId`; bidder bid:
`Bidder.profileId`). A match with one of the user's selected profiles puts the job in step 4. Only these
profiles count, so another user's apply with their own profile doesn't move my job. Rejected later → the job goes
back to step 3. Shown **inside each profile's chip** in the list's "Resume per profile" column (e.g. `✓ Ana applied · tailored`,
`Raj · Fixed 84` = resume ready, not applied yet), not as separate text. No writes from the app; the extension stays
the only source. The Applied tab is per matched job; it will not equal
the extension's total bid count (bids for jobs not on this page).

### What goes away / where things move

| Today | Becomes |
|---|---|
| Auto apply runs list, New run panel, StepTrack, run page | Gone from the UI; the page manages it (Backend) |
| Profile picker ×4, model lists ×2, min-score sliders ×3, prompt column vs Template-Prompt | My profiles bar (one) |
| "Approve" inside a run (Worth applying) | Gone: one Approve, in Review |
| Tailor resume → Generate form | + Add job |
| Generated resumes tab | Side panel per job; full history stays at **Resume history** (link in the header), for older and generator resumes |
| Tailor resume → Prompts tab (`/preferences`) | Profiles → Default prompts (already planned in the reorg spec) |
| Scraper Days / All jobs / Sites tabs | Day picker on Jobs; All jobs and Sites stay under Scraper ⚙ for admins |
| "Screening" (job checks) vs "Screening Q&A" | "Checks" (flags) vs "Application questions" |

### Words (one glossary, used everywhere)

Review · Approve / Skip · Needs tailoring · Fixed resume · Tailored resume · Resumes ready · Applied (Bid Track) ·
Minimum match · My profiles · Application questions · Checks.

## AI usage (decided 2026-12-07)

AI runs only when a person clicks for it. Opening a day, syncing, polling and changing settings use no AI: stored
descriptions and the cached extraction are reused, scoring and fixed picks are rule-based, the prompt pick is
keyword-based. AI runs on Approve (the existing one cached extraction per job), on Add job / sheet import (one
extraction each), on Tailor / Tailor all (only profiles without a fixed resume at or above the minimum match;
"Tailor all" confirms count and estimated cost first), and on per-job cover letter or application-question clicks.
**No bulk cover letters or application questions**: Tailor never generates a cover letter on this page; cover
letters and questions are generated one job and one profile at a time from the side panel.

## Backend

Build on what exists; no change to scoring, extraction, fixed forks or the resume queue.

- **Per-user state without visible runs.** Keep `JobApplyRun`/`JobApplyRow` as the store, one **implicit run per
  (user, day)**, created on first open of that day. New: **append rows** to an existing run when more jobs are approved
  or added (today a run's rows are fixed at creation), and re-score when the user's profiles or minimum change
  (the minimum-change sync already exists for fixed forks). Builder's call: an endpoint like
  `POST /jobs/days/{day}/sync`, called on page open and after approve/add.
- **Run lifetime: 30 days** (decided 2026-12-07). `RUN_RETENTION_DAYS` 7 → 30, matching `CACHE_DAYS` and the default
  max posting age. Prod today: ~105 MB of rows per 7 days (12,268 rows, ~8.5 KB each), so ~450 MB at 30 days; confirm
  the Atlas tier has room before deploy. Changing the TTL index's `expireAfterSeconds` is not needed (TTL is on
  `expiresAt`); existing rows keep their 7-day `expiresAt` unless back-filled. Days past 30 still show Review
  (scraper data), Applied (Bid data) and their resumes from `ResumeApplication` (permanent), read-only.
- **User settings:** profiles, resume model, cover letter, minimum match stored on the user (existing `/profile`
  store or a small new document, builder's call).
- **Added / sheet jobs:** rows in the adder's run for the day (the run model already holds URL- and sheet-sourced
  rows; the worker fetches pages for URL-only rows). Sheet import reuses `sheet-preview`. Not `manual-import`,
  which reads the team's manual sheet.
- **Applied lookup:** new read endpoint (or field on the Jobs list response) as described above, batched per
  request (one `bids` query by url keys for the visible jobs, one `bidders` lookup). Needs an index usable for that
  query (e.g. a stored `jobUrlKey` on `Bid`, back-filled). Builder decides whether to store the key or compute it.
- **One list endpoint** for the page: jobs of the day with review state, flags, per-profile resume state, scores,
  applied status, so the page makes one call per tab change, not one per row.

## Rollout

1. Build `/jobs` behind a feature flag (admins first), old pages untouched.
2. Parity checklist before switching: everything in "What goes away" is reachable; download folder format,
   sheet export, Q&A, cover letters, cancel/retry tailoring, daily cap, keyboard shortcuts for review.
3. Switch the sidebar to Jobs; old routes redirect (`/job-applies`, `/job-applies/:runId` → `/jobs?day=`;
   `/resume` → `/jobs` with Add job open; `/job-scraper/days/:day` → `/jobs?day=`; `/resume/generated` →
   Resume history). Slack/bookmark links keep working.
4. Remove old pages after two weeks without issues.

## Constraints

- Local dev talks to **prod MongoDB**: new indexes and back-fills (Bid url key) go through the deployed backend's
  startup migration, never a local run.
- Bid counts and pay stay exactly as today; this page only reads bids. Resume `countsAsBid`: scraped-job resumes
  as Job Applies today (False), added-job resumes as the generator today (counts at creation).
- `JobApplyRun.tsx` is 1,450 lines; reuse its parts (ScreeningReport flags, PromptCell, JobInfoPanel, download,
  ExportSheetDialog) rather than port the page.

## Calls made in the design (check these)

- Days table is the landing page (replaces the scraper Days list); a day opens the four-step view.
- Implicit per-(user, day) run as the store; retention 30 days (user confirmed).
- Settings saved server-side per user.
- Export checks moves to Review's overflow menu.
- Resume history kept as a link for older / generator resumes.
- Old pages removed two weeks after switch-over.

## Left to the builder

Endpoint shapes and names; where user settings live; storing vs computing the Bid url key; component split;
polling vs refetch for tailoring progress; empty and error states (follow existing pages); keyboard shortcuts carried
over from the day review page.
