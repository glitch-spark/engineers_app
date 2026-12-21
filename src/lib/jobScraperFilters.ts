/**
 * Job scraper filters, kept in the URL so a reload or a shared link keeps them.
 *
 * Pure mapping: URL values (strings, possibly junk) -> typed filters -> the `GET /job-scraper/jobs` request.
 * URL `band` is the API's `size`; `from`/`to` are `postedFrom`/`postedTo`.
 */
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../components/Pagination';
import type { ExportBody, ScrapedJobsParams, ScrapedRole, SizeBand } from '../api/endpoints';

export type JobScraperKey =
  | 'site' | 'band' | 'role' | 'location' | 'from' | 'to' | 'exported' | 'source' | 'dup' | 'q' | 'run' | 'closed' | 'nonswe' | 'sort' | 'page' | 'limit';
export type JobScraperUrlValues = Record<JobScraperKey, string>;

export const JOB_SCRAPER_URL_DEFAULTS: JobScraperUrlValues = {
  site: '',
  band: '',
  role: '',
  location: '',
  from: '',
  to: '',
  exported: '',
  source: '',
  dup: 'hide',
  q: '',
  run: '',
  closed: 'hide',
  nonswe: 'hide',
  sort: 'posted',
  page: '1',
  limit: String(DEFAULT_PAGE_SIZE),
};

export const SIZE_BAND_LABEL: Record<SizeBand, string> = {
  le1k: '≤1k',
  '1k_5k': '1k–5k',
  gt5k: '5k+',
  unknown: 'Unknown',
  unverified: 'Cannot be verified',
};

export const ROLE_LABEL: Record<ScrapedRole, string> = {
  backend: 'Backend',
  fullstack: 'Full stack',
  frontend: 'Frontend',
  mobile: 'Mobile',
  ml_ai: 'ML/AI',
  data: 'Data',
  devops_sre: 'DevOps/SRE',
  other_swe: 'Other SWE',
  non_swe: 'Not SWE',
  unknown: 'Unknown',
};

export type JobScraperFilters = {
  site: string;
  band: SizeBand[];
  role: ScrapedRole[];
  location: (keyof typeof LOCATION_LABEL)[];
  from: string;
  to: string;
  exported: '' | 'yes' | 'no';
  source: '' | 'scraped' | 'manual';
  dup: 'hide' | 'show' | 'only';
  q: string;
  run: string;
  closed: 'hide' | 'show';
  nonswe: 'hide' | 'show';
  sort: 'posted' | 'seen';
  page: number;
  limit: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pickList<T extends string>(raw: string, labels: Record<T, string>): T[] {
  return raw.split(',').map((s) => s.trim()).filter((s): s is T => Object.prototype.hasOwnProperty.call(labels, s));
}

function pickOne<T extends string>(raw: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

/** URL values -> typed filters. Never throws; bad values fall back to the defaults. */
export function parseJobScraperValues(values: JobScraperUrlValues): JobScraperFilters {
  const page = Number.parseInt(values.page, 10);
  const limit = Number.parseInt(values.limit, 10);
  return {
    site: values.site.trim(),
    band: pickList(values.band, SIZE_BAND_LABEL),
    role: pickList(values.role, ROLE_LABEL),
    location: pickList(values.location, LOCATION_LABEL),
    from: DATE_RE.test(values.from) ? values.from : '',
    to: DATE_RE.test(values.to) ? values.to : '',
    exported: pickOne(values.exported, ['', 'yes', 'no'] as const, ''),
    source: pickOne(values.source, ['', 'scraped', 'manual'] as const, ''),
    dup: pickOne(values.dup, ['hide', 'show', 'only'] as const, 'hide'),
    q: values.q,
    run: values.run.trim(),
    closed: pickOne(values.closed, ['hide', 'show'] as const, 'hide'),
    nonswe: pickOne(values.nonswe, ['hide', 'show'] as const, 'hide'),
    sort: pickOne(values.sort, ['posted', 'seen'] as const, 'posted'),
    page: Number.isFinite(page) && page > 1 ? page : 1,
    limit: PAGE_SIZES.includes(limit) ? limit : DEFAULT_PAGE_SIZE,
  };
}

/** `GET /job-scraper/jobs`: lists comma-joined, empty filters left out. */
export function jobScraperListParams(f: JobScraperFilters): ScrapedJobsParams {
  const p: ScrapedJobsParams = { dup: f.dup, sort: f.sort, page: f.page, limit: f.limit };
  if (f.site) p.site = f.site;
  if (f.band.length) p.size = f.band.join(',');
  if (f.role.length) p.role = f.role.join(',');
  if (f.location.length) p.location = f.location.join(',');
  if (f.from) p.postedFrom = f.from;
  if (f.to) p.postedTo = f.to;
  if (f.exported) p.exported = f.exported;
  if (f.source) p.source = f.source;
  if (f.q.trim()) p.q = f.q.trim();
  if (f.run) p.run = f.run;
  if (f.closed === 'show') p.closed = 'show';
  if (f.nonswe === 'show') p.nonswe = 'show';
  return p;
}

/** `POST /job-scraper/export` body: same filters as the list, lists as arrays, no paging. */
export function jobScraperExportBody(f: JobScraperFilters, target: ExportBody['target'], dryRun?: boolean, tab?: string): ExportBody {
  const { page: _p, limit: _l, size, role, location, ...rest } = jobScraperListParams(f);
  const body: ExportBody = { ...rest, target };
  if (size) body.size = f.band;
  if (role) body.role = f.role;
  if (location) body.location = f.location;
  if (tab) body.tab = tab;
  if (dryRun) body.dryRun = true;
  return body;
}

/** Backend timestamps are naive UTC (no "Z"); parse them as UTC. */
export const parseUtc = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
/** "Daily" for all 7, else runs of 3+ consecutive days as "Mon–Sat" and the rest as a comma list. */
export function daysLabel(days: number[] = ALL_DAYS): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length === 7) return 'Daily';
  const parts: string[] = [];
  for (let i = 0; i < d.length; ) {
    let j = i;
    while (d[j + 1] === d[j] + 1) j++;
    if (j - i >= 2) parts.push(`${WEEKDAYS[d[i]]}–${WEEKDAYS[d[j]]}`);
    else for (let k = i; k <= j; k++) parts.push(WEEKDAYS[d[k]]);
    i = j + 1;
  }
  return parts.join(', ');
}

// ---------- Jobs day review (`/jobs?step=review&day=`) ----------

export type DayKey = JobScraperKey | 'review' | 'posted' | 'workMode' | 'location' | 'seniority' | 'clearance' | 'citizens' | 'group' | 'assignee';
export type DayUrlValues = Record<DayKey, string>;

/** `review`: the tab (`all` = every status); `clearance` hides "required" unless `show`; `citizens=hide` hides citizens-only; `group=off` turns company grouping off. */
export const DAY_URL_DEFAULTS: DayUrlValues = {
  ...JOB_SCRAPER_URL_DEFAULTS,
  // The team targets US remote jobs: on-site / hybrid and foreign-only postings are hidden until a reviewer picks them.
  review: 'new', posted: '', workMode: 'remote,unknown', location: 'us,worldwide,americas,not_stated', seniority: '',
  clearance: 'hide', citizens: 'show', group: 'on',
  // Assigned to: '' = mine when I have links that day, else everyone's; 'all' | 'me' | 'none' | a user id
  assignee: '',
};

export const POSTED_LABEL = { '24h': '24 h', '3d': '3 d', '7d': '7 d', '30d': '30 d', '60d': '60 d', custom: 'custom' } as const;
export type PostedPreset = keyof typeof POSTED_LABEL;
export const WORK_MODE_LABEL = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site', unknown: 'Not stated' };
export const LOCATION_LABEL = { us: 'US', worldwide: 'Worldwide', americas: 'Americas', other: 'Other', not_stated: 'Not stated' };
export const SENIORITY_LABEL = {
  intern: 'Intern', junior: 'Junior', mid: 'Mid', senior: 'Senior', staff: 'Staff', principal: 'Principal', director: 'Director',
};

/** What Clear puts back on the day review (the tab is not a filter). */
export const DAY_CLEAR_KEYS: DayKey[] = [
  'source', 'site', 'band', 'role', 'from', 'to', 'dup', 'q', 'closed', 'nonswe', 'posted', 'workMode', 'location', 'seniority', 'clearance', 'citizens',
];
/** To review's team filters ("which jobs we want"): a review lead sets them for everyone (app/job_scraper/team_filters.py).
 *  Search, Show, Source, Assigned to and grouping stay personal. */
export const TEAM_KEYS: readonly DayKey[] = [
  'band', 'role', 'from', 'to', 'dup', 'closed', 'nonswe', 'posted', 'workMode', 'location', 'seniority', 'clearance', 'citizens',
];
export const dayCanClear = (values: DayUrlValues) => DAY_CLEAR_KEYS.some((k) => values[k].trim() !== DAY_URL_DEFAULTS[k]);

/** The day's Source pick: '' | scraped | manual | `site:<name>` (scraped from that site). An old `site=<name>` link reads as
 * `site:<name>`; anything else is no filter. */
export function daySource(v: DayUrlValues): string {
  const s = v.source.trim();
  if (s === 'scraped' || s === 'manual' || /^site:.+/.test(s)) return s;
  return !s && v.site.trim() ? `site:${v.site.trim()}` : '';
}

/** URL values -> `GET /job-scraper/days/{day}/jobs` params. All strings: the backend rejects JSON booleans in review filters. */
export function dayJobsParams(v: DayUrlValues): Record<string, string> {
  const f = parseJobScraperValues(v);
  const posted = pickOne(v.posted, Object.keys(POSTED_LABEL) as PostedPreset[], '' as PostedPreset);
  const custom = posted === 'custom';
  // exported / run have no control on the day review: never sent. Site is part of `source` (daySource).
  const base = jobScraperListParams({ ...f, from: custom ? f.from : '', to: custom ? f.to : '', exported: '', source: '', run: '', site: '' });
  const p: Record<string, string> = Object.fromEntries(Object.entries(base).map(([k, x]) => [k, String(x)]));
  const source = daySource(v);
  if (source) p.source = source;
  if (v.review !== 'all') p.review = pickOne(v.review, ['new', 'approved', 'skipped'] as const, 'new');
  if (posted) p.posted = posted;
  const lists: [string, string[]][] = [
    ['workMode', pickList(v.workMode, WORK_MODE_LABEL)],
    ['seniority', pickList(v.seniority, SENIORITY_LABEL)],
  ];
  for (const [k, l] of lists) if (l.length) p[k] = l.join(',');
  p.hideClearance = v.clearance === 'show' ? 'false' : 'true';
  if (v.citizens === 'hide') p.hideCitizensOnly = 'true';
  return p;
}

/** `POST /job-scraper/days/{day}/review` `filters`: the list params without paging or sort. */
export function dayReviewFilters(p: Record<string, string>): Record<string, string> {
  const { page: _p, limit: _l, sort: _s, ...rest } = p;
  return rest;
}

/** A team day runs 22:00 -> 22:00 in `tz` (same as the backend's days.DAY_START): after 10 pm it is tomorrow's list. */
export const DAY_START_HOUR = 22;
export function teamDay(tz?: string, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + (24 - DAY_START_HOUR) * 3600_000);
  return shifted.toLocaleDateString('en-CA', tz ? { timeZone: tz } : undefined);
}
