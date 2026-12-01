/**
 * Job scraper filters, kept in the URL so a reload or a shared link keeps them.
 *
 * Pure mapping: URL values (strings, possibly junk) -> typed filters -> the `GET /job-scraper/jobs` request.
 * URL `band` is the API's `size`; `from`/`to` are `postedFrom`/`postedTo`.
 */
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../components/Pagination';
import type { ExportBody, ScrapedJobsParams, ScrapedRole, SizeBand } from '../api/endpoints';

export type JobScraperKey =
  | 'site' | 'band' | 'role' | 'from' | 'to' | 'exported' | 'source' | 'dup' | 'q' | 'run' | 'closed' | 'nonswe' | 'sort' | 'page' | 'limit';
export type JobScraperUrlValues = Record<JobScraperKey, string>;

export const JOB_SCRAPER_URL_DEFAULTS: JobScraperUrlValues = {
  site: '',
  band: '',
  role: '',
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
};

export type JobScraperFilters = {
  site: string;
  band: SizeBand[];
  role: ScrapedRole[];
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
  const { page: _p, limit: _l, size, role, ...rest } = jobScraperListParams(f);
  const body: ExportBody = { ...rest, target };
  if (size) body.size = f.band;
  if (role) body.role = f.role;
  if (tab) body.tab = tab;
  if (dryRun) body.dryRun = true;
  return body;
}

/** Whether any filter differs from its default (the Clear button). Sort, page and limit are not filters. */
export function jobScraperCanClear(values: JobScraperUrlValues): boolean {
  return JOB_SCRAPER_CLEAR_KEYS.some((k) => values[k].trim() !== JOB_SCRAPER_URL_DEFAULTS[k]);
}

/** What Clear puts back. */
export const JOB_SCRAPER_CLEAR_KEYS: JobScraperKey[] = [
  'site', 'band', 'role', 'from', 'to', 'exported', 'source', 'dup', 'q', 'run', 'closed', 'nonswe',
];

/** Backend timestamps are naive UTC (no "Z"); parse them as UTC. */
export const parseUtc = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
