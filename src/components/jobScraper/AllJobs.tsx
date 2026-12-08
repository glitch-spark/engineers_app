import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import {
  JOB_SCRAPER_CLEAR_KEYS, JOB_SCRAPER_URL_DEFAULTS, LOCATION_LABEL, ROLE_LABEL, SIZE_BAND_LABEL,
  jobScraperCanClear, jobScraperListParams, parseJobScraperValues, parseUtc,
} from '../../lib/jobScraperFilters';
import { dayLabel } from '../../lib/jobsDay';
import { notify } from '../../lib/notify';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import LoadingSpinner from '../LoadingSpinner';
import Pagination from '../Pagination';
import Select from '../Select';
import { CheckList, DUP_OPTIONS, Dropdown, LINK, NonSweToggle, ROW, listSummary } from './DayFilters';
import ExportModal from './ExportModal';
import JobPanel, { stepJob } from './JobPanel';
import { jobNotes } from './ReviewTable';
import { DECIDED, jobFit, jobWarning, postedAge } from './reviewFacts';
import type { DiscardGuard } from './useDiscardGuard';

const URL_DEFAULTS = { ...JOB_SCRAPER_URL_DEFAULTS, show: '' };
type Values = typeof URL_DEFAULTS;
/** Behind "More". */
const MORE_KEYS = ['exported', 'source', 'dup', 'closed', 'nonswe', 'show'] as const;
const SORT_LABEL = { posted: 'Newest posted', seen: 'Newest seen' };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const status = (j: api.DayJob) => (j.applied ? { text: 'Applied', className: 'font-semibold text-emerald-700 dark:text-emerald-400' }
  : j.review === 'approved' || j.review === 'skipped' ? { ...DECIDED[j.review], text: j.review === 'approved' ? 'Approved' : 'Skipped' }
  : { text: 'To review', className: 'text-body' });

/**
 * Jobs page "All jobs" tab: every stored job (the old Job scraper All jobs filters, sort, export and paging) in the review
 * table style. `discard`: the page's unsaved-edits guard (it also guards the page's tabs and Add job).
 */
export default function AllJobs({ discard }: { discard: DiscardGuard }) {
  const id = useId();
  const isAdmin = useAuth().user?.role === 'admin';
  const { mutate } = useSWRConfig();
  const [values, rawPatch] = useUrlFilters(URL_DEFAULTS);
  const { guard, onDirty, filtersKey, link } = discard;
  const patch = useCallback((p: Partial<Values>) => guard(() => rawPatch(p), true), [guard, rawPatch]);
  const navigate = useNavigate();
  const filters = useMemo(() => parseJobScraperValues(values), [values]);
  const showAll = values.show === 'all';
  const params = useMemo(() => ({ ...jobScraperListParams(filters), ...(showAll ? { show: 'all' as const } : {}) }), [filters, showAll]);

  const { data, error, isLoading } = useSWR(['job-scraper-jobs', params] as const, () => api.listScrapedJobs(params), {
    keepPreviousData: true,
    refreshInterval: (d) => (d && d.detailsPending > 0 ? 10_000 : 0),
  });
  const { data: summary } = useSWR(['job-scraper-summary', 7] as const, () => api.getScraperSummary(7));
  const { data: runInfo } = useSWR(filters.run ? ['job-scraper-run', filters.run] as const : null, () => api.getScrapeRun(filters.run));
  const { data: settings, mutate: refreshSettings } = useSWR('job-scraper-settings', api.getScraperSettings);
  const [exporting, setExporting] = useState(false);
  const exportBlocked = !settings?.sheet.sheetUrl && !isAdmin; // admins can enter the link inside the export dialog
  const refreshList = () => void mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-jobs');

  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  const retryingRef = useRef(new Set<string>());
  async function retry(jobId: string) {
    if (retryingRef.current.has(jobId)) return;
    retryingRef.current.add(jobId);
    setRetrying(new Set(retryingRef.current));
    try {
      await api.retryJobDetails(jobId);
    } catch (e) {
      notify.error(e);
    } finally {
      retryingRef.current.delete(jobId);
      setRetrying(new Set(retryingRef.current));
      refreshList();
    }
  }

  const [openId, setOpenId] = useState<string | null>(null);
  const jobs = data?.jobs ?? [];
  const ids = jobs.map((j) => j.id);
  const openRow = (jobId: string) => (jobId === openId ? undefined : guard(() => setOpenId(jobId)));

  const sites = summary?.sites.map((s) => s.site) ?? [];
  const siteList = filters.site && !sites.includes(filters.site) ? [...sites, filters.site] : sites;
  const radios = (name: string, value: string, opts: [string, string][], set: (v: string) => void) => opts.map(([v, l]) => (
    <label key={v} className={ROW}><input type="radio" name={`${id}-${name}`} value={v} checked={value === v} onChange={() => set(v)} />{l}</label>
  ));
  const clearOne = (p: Partial<Values>) => <button type="button" className={`${LINK} px-2`} onClick={() => patch(p)}>Clear</button>;
  const list = (key: 'role' | 'band' | 'location', label: string, labels: Record<string, string>) => (
    <Dropdown label={label} value={listSummary(values[key], labels, 'Any')}>
      <CheckList raw={values[key]} labels={labels} set={(v) => patch({ [key]: v })} />{clearOne({ [key]: '' })}
    </Dropdown>
  );
  const select = (key: 'exported' | 'source' | 'dup', label: string, options: { value: string; label: string }[]) => (
    <FilterField label={label} htmlFor={`${id}-${key}`}>
      <Select id={`${id}-${key}`} className="w-full text-sm" value={values[key]} onChange={(v) => patch({ [key]: v })} options={options} />
    </FilterField>
  );
  const moreOn = MORE_KEYS.filter((k) => values[k].trim() !== URL_DEFAULTS[k]).length;
  const posted = filters.from || filters.to ? `${filters.from || '…'} – ${filters.to || '…'}` : 'Any';
  const runStarted = runInfo ? runInfo.startedAt ?? runInfo.createdAt : null;

  return (
    <div className="space-y-4">
      <div key={filtersKey} className="flex flex-wrap items-center gap-2">
        <SearchFilter label="Search" hideLabel value={filters.q} onChange={(q) => patch({ q })} placeholder="Title or company…" maxLength={100} />
        <Dropdown single label="Site" value={filters.site || 'All'}>
          <div className="max-h-72 overflow-auto">{radios('site', filters.site, [['', 'All sites'], ...siteList.map((s): [string, string] => [s, s])], (site) => patch({ site }))}</div>
        </Dropdown>
        {list('role', 'Role', ROLE_LABEL)}
        {list('location', 'Location', LOCATION_LABEL)}
        {list('band', 'Size', SIZE_BAND_LABEL)}
        <Dropdown label="Posted" value={posted}>
          <div className="flex flex-col gap-1 px-2">
            <input type="date" className="input text-sm" aria-label="Posted from" value={filters.from} onChange={(e) => patch({ from: e.target.value })} />
            <input type="date" className="input text-sm" aria-label="Posted to" value={filters.to} onChange={(e) => patch({ to: e.target.value })} />
          </div>
          {clearOne({ from: '', to: '' })}
        </Dropdown>
        <Dropdown label={moreOn ? `More (${moreOn} on)` : 'More'}>
          <div className="w-60 space-y-2">
            {select('exported', 'Exported', [{ value: '', label: 'All' }, { value: 'no', label: 'Not exported' }, { value: 'yes', label: 'Exported' }])}
            {select('source', 'Source', [{ value: '', label: 'All' }, { value: 'scraped', label: 'Scraped' }, { value: 'manual', label: 'Manual' }])}
            {select('dup', 'Duplicates', DUP_OPTIONS)}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={filters.closed === 'show'} onChange={(e) => patch({ closed: e.target.checked ? 'show' : 'hide' })} />
              Show closed
            </label>
            <NonSweToggle values={values} patch={patch} />
            <label className="flex items-center gap-2 text-sm" title="Skipped jobs and jobs the team applied to are hidden by default">
              <input type="checkbox" checked={showAll} onChange={(e) => patch({ show: e.target.checked ? 'all' : '' })} />
              Show skipped and applied
            </label>
          </div>
        </Dropdown>
        {(jobScraperCanClear(values) || showAll) && (
          <button type="button" className={LINK} onClick={() => patch(Object.fromEntries([...JOB_SCRAPER_CLEAR_KEYS, 'show'].map((k) => [k, undefined])))}>Clear all</button>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Dropdown single label="Sort" value={SORT_LABEL[filters.sort]}>
            {radios('sort', filters.sort, Object.entries(SORT_LABEL), (sort) => patch({ sort }))}
          </Dropdown>
          <button type="button" className="btn" disabled={exportBlocked} title={exportBlocked ? 'Ask an admin to set the sheet link' : undefined}
            onClick={() => setExporting(true)}>Export to master sheet</button>
        </span>
      </div>

      {filters.run && (
        <span className="inline-flex items-center gap-1 rounded border border-zinc-200 px-2 py-0.5 text-xs dark:border-zinc-700">
          Run {runStarted ? parseUtc(runStarted).toLocaleString() : filters.run}
          <button type="button" className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10" aria-label="Clear run filter" onClick={() => patch({ run: '' })}>×</button>
        </span>
      )}
      {!!data?.detailsPending && <p className="text-sm text-muted">{data.detailsPending} details pending</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        {isLoading && !jobs.length ? <LoadingSpinner className="p-6" text="Loading..." /> : (
          <div className="panel overflow-x-auto">
            {error && <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {errText(error)}</p>}
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-semibold text-muted dark:border-zinc-700">
                  <th className="py-2.5 pl-4 pr-2">Job</th>
                  <th className="px-2 py-2.5">Fit</th>
                  <th className="w-[70px] px-2 py-2.5">Posted</th>
                  <th className="w-[110px] px-2 py-2.5">Day</th>
                  <th className="w-[100px] py-2.5 pl-2 pr-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {!jobs.length ? <tr><td colSpan={5} className="p-6 text-sm text-muted">No jobs match these filters.</td></tr> : jobs.map((j) => {
                  const warning = jobWarning(j);
                  const note = jobNotes({ ...j, applied: false }); // Status says Applied
                  const s = status(j);
                  return (
                    <tr key={j.id} className={`cursor-pointer align-top ${j.id === openId ? 'bg-sky-50 dark:bg-sky-950/40' : ''}`}
                      onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button,input,select,textarea,label')) openRow(j.id); }}>
                      <td className="py-3 pl-4 pr-2">
                        <button type="button" className="text-left font-semibold text-strong hover:underline" onClick={() => openRow(j.id)}>
                          {j.title || (j.details === 'pending' ? '(details pending)' : '(no title)')}
                        </button>
                        <div className="mt-0.5 text-[13px] text-body">{[j.company, j.location].filter(Boolean).join(' · ')}</div>
                        {note && <div className="text-xs text-muted">{note}</div>}
                        {j.details === 'failed' && (
                          <button type="button" className="link text-xs" title={j.detailsError ?? undefined} disabled={retrying.has(j.id)} onClick={() => void retry(j.id)}>Retry</button>
                        )}
                      </td>
                      <td className="px-2 py-3 text-[13px] text-body">
                        {jobFit(j)}
                        {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{warning}</div>}
                      </td>
                      <td className="px-2 py-3 text-[13px] text-muted">{postedAge(j.postedAt) || '—'}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-[13px]"><Link className="link" to={`/jobs?step=review&day=${j.day}`} onClick={link(() => navigate(`/jobs?step=review&day=${j.day}`))}>{dayLabel(j.day)}</Link></td>
                      <td className={`whitespace-nowrap py-3 pl-2 pr-4 text-[13px] ${s.className}`}>{s.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="lg:sticky lg:top-20">
          {openId ? (
            <JobPanel key={openId} id={openId} when="that day" onClose={() => setOpenId(null)} onMove={(d) => setOpenId(stepJob(ids, openId, d))}
              onAdvance={() => setOpenId(stepJob(ids, openId, 1, true))} onDirty={onDirty} onChanged={() => {
                void mutate((k) => Array.isArray(k) && (k[0] === 'job-scraper-jobs' || k[0] === 'job-scraper-job'));
                void mutate('job-scraper-days');
              }} />
          ) : <aside aria-label="Job details" className="panel p-5 text-sm text-body">Click a job to read it here.</aside>}
        </div>
      </div>

      <Pagination info={data?.pagination} onPage={(page) => patch({ page: String(page) })} pageSize={filters.limit}
        onPageSize={(limit) => patch({ limit: String(limit) })} label="Jobs pagination" />

      {exporting && settings && (
        <ExportModal filters={filters} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { setExporting(false); void refreshSettings(); }}
          onExported={() => { void refreshSettings(); refreshList(); }} />
      )}
    </div>
  );
}
