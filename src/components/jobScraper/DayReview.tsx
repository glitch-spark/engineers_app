import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/useAuth';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { DAY_URL_DEFAULTS, dayJobsParams, dayReviewFilters, teamDay } from '../../lib/jobScraperFilters';
import { notify } from '../../lib/notify';
import ConfirmDialog from '../ConfirmDialog';
import { useUnsavedGuard } from '../profiles/recordFields';
import Pagination from '../Pagination';
import Tabs from '../Tabs';
import CompanyGroups from './CompanyGroups';
import DayFilters from './DayFilters';
import { PILL_OK, PILL_PLAIN, PILL_WARN } from './DaysList';
import ExportModal from './ExportModal';
import FactTags from './FactTags';
import JobPanel, { stepJob } from './JobPanel';
import { JobsTable, type ExtraColumn } from './JobsTable';
import ReviewTable, { BulkBar, ReviewRows, type ReviewRowProps } from './ReviewTable';
import { APPROVE_SM, SKIP_SM } from './reviewFacts';

const n = (x: number) => x.toLocaleString('en-US');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const REVIEW_PILL: Record<api.ReviewStatus, string> = { new: PILL_PLAIN, approved: PILL_OK, skipped: PILL_WARN };
const ACTION = 'rounded px-1.5 text-xs hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-50';
const DONE_LABEL: Record<api.ReviewStatus, string> = { new: 'back to review', approved: 'approved', skipped: 'skipped' };

/**
 * One person reviews the day's new jobs for the team: tabs, filters, bulk approve/skip, job panel, export.
 * `variant="jobs"` (the Jobs page) lays the same data and actions out as one Job · Fit · Posted · Decision table.
 */
export default function DayReview({ day, onApproved, exporting = false, onExportClose, variant = 'scraper', actions }: {
  day: string;
  /** Jobs variant: page actions (the "More actions" menu) at the end of the filter row, before Group by company. */
  actions?: ReactNode;
  variant?: 'scraper' | 'jobs';
  onApproved?: () => void;
  /** The page's "Export filtered…" button opens the modal; it lives here because it needs the filters. */
  exporting?: boolean;
  onExportClose?: () => void;
}) {
  const { mutate } = useSWRConfig();
  const [values, rawPatch] = useUrlFilters(DAY_URL_DEFAULTS);
  // Jobs panel with unsaved edits: ask before anything that would drop it (another row, filter, tab, page).
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  const [leaving, setLeaving] = useState<{ fn: () => void; filter?: boolean } | null>(null);
  const [filtersKey, setFiltersKey] = useState(0); // bumped on Cancel so the debounced search box shows the URL's value again
  const guard = (fn: () => void) => (dirtyRef.current ? setLeaving({ fn }) : fn());
  const patch: typeof rawPatch = useCallback((p) => (dirtyRef.current ? setLeaving({ fn: () => rawPatch(p), filter: true }) : rawPatch(p)), [rawPatch]);
  const baseParams = useMemo(() => dayJobsParams(values), [values]);
  const grouped = values.group !== 'off';
  const params = useMemo(() => (grouped ? { ...baseParams, groups: 'hide' } : baseParams), [baseParams, grouped]);
  const paramsKey = JSON.stringify(params);

  const { data: info } = useSWR(['job-scraper-day', day] as const, () => api.getScrapeDay(day));
  const dataKey = `${day}|${paramsKey}`;
  // keepPreviousData shows the last list while the next loads; `loaded` says whether `data` is for the current day + filters.
  const { data, error, isLoading } = useSWR(['job-scraper-day-jobs', day, paramsKey] as const,
    () => api.listDayJobs(day, params).then((r) => ({ ...r, key: dataKey })), { keepPreviousData: true });
  const loaded = data?.key === dataKey;
  const { data: summary } = useSWR(['job-scraper-summary', 7] as const, () => api.getScraperSummary(7));

  // Selection belongs to one day + filter set + page; any change drops it (also when changed back).
  const [sel, setSel] = useState<{ key: string; ids: Set<string> }>({ key: dataKey, ids: new Set() });
  if (sel.key !== dataKey) setSel({ key: dataKey, ids: new Set() });
  const selected = sel.key === dataKey ? sel.ids : new Set<string>();
  const [busy, setBusy] = useState(false);
  const isAdmin = useAuth().user?.role === 'admin';
  const { data: settings, mutate: refreshSettings } = useSWR('job-scraper-settings', api.getScraperSettings);
  const dayScope = useMemo(() => ({ day, filters: dayReviewFilters(baseParams) }), [day, baseParams]);
  const [confirmAll, setConfirmAll] = useState<api.ReviewStatus | null>(null);
  const jobs = data?.jobs ?? [];
  const total = loaded ? data.pagination.total : 0;

  function select(ids: string[], on: boolean) {
    const next = new Set(selected);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setSel({ key: dataKey, ids: next });
  }

  // Like the selection: the open job belongs to one day + filter set + page.
  const [open, setOpen] = useState<{ key: string; id: string | null }>({ key: dataKey, id: null });
  const openId = open.key === dataKey ? open.id : null;
  const setOpenId = (id: string | null) => setOpen({ key: dataKey, id });
  const openRow = (id: string) => (id === openId ? undefined : guard(() => setOpenId(id)));
  const [groupIds, setGroupIds] = useState<string[]>([]); // expanded company group, shown above the list
  const ids = [...groupIds, ...jobs.map((j) => j.id)];

  const refreshDay = () => {
    void mutate((k) => Array.isArray(k) && ((String(k[0]).startsWith('job-scraper-day') && k[1] === day) || k[0] === 'job-scraper-job'));
    void mutate('job-scraper-days');
  };

  // Group/panel actions may approve too; the shell's sync is idempotent, so over-calling is harmless.
  const changed = () => { refreshDay(); onApproved?.(); };

  // Jobs page: rows decided this session stay listed (with Undo) until the day, tab, filters or page change.
  const [decided, setDecided] = useState<{ key: string; map: Record<string, api.ReviewStatus> }>({ key: dataKey, map: {} });
  if (decided.key !== dataKey) setDecided({ key: dataKey, map: {} }); // like the selection: dropped even when changed back
  const decidedMap = decided.key === dataKey ? decided.map : {};
  const mark = (ids: string[], status: api.ReviewStatus) =>
    setDecided((d) => ({ key: dataKey, map: { ...(d.key === dataKey ? d.map : {}), ...Object.fromEntries(ids.map((id) => [id, status])) } }));

  async function review(status: api.ReviewStatus, ids: string[] | 'matching') {
    setBusy(true);
    try {
      const r = await api.reviewDayJobs(day, ids === 'matching' ? { status, filters: dayReviewFilters(params) } : { status, ids });
      notify.success(`${n(r.updated)} ${r.updated === 1 ? 'job' : 'jobs'} ${DONE_LABEL[status]}`);
      mark(ids === 'matching' ? jobs.map((j) => j.id) : ids, status);
      setSel({ key: dataKey, ids: new Set() });
      refreshDay();
      if (status === 'approved') onApproved?.();
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
      setConfirmAll(null);
    }
  }

  const reviewColumn: ExtraColumn<api.DayJob> = {
    header: 'Review',
    cell: (j) => {
      const status = j.review ?? 'new';
      const name = j.title || j.url;
      return (
        <div className="flex flex-wrap items-center gap-1 whitespace-nowrap">
          <span className={REVIEW_PILL[status]}>{status}</span>
          {status !== 'approved' && <button type="button" className={ACTION} disabled={busy} aria-label={`Approve ${name}`} title="Approve" onClick={() => review('approved', [j.id])}>✓</button>}
          {status !== 'skipped' && <button type="button" className={ACTION} disabled={busy} aria-label={`Skip ${name}`} title="Skip" onClick={() => review('skipped', [j.id])}>✗</button>}
          {status !== 'new' && <button type="button" className={ACTION} disabled={busy} aria-label={`Undo ${name}`} title="Back to review" onClick={() => review('new', [j.id])}>Undo</button>}
          {j.reviewBy && <div className="w-full text-xs text-muted">{j.reviewBy.startsWith('duplicate of ') ? j.reviewBy : `by ${j.reviewBy}`}</div>}
        </div>
      );
    },
  };
  const factsColumn: ExtraColumn<api.DayJob> = { header: 'Facts', cell: (j) => <FactTags facts={j.facts} postedAt={j.postedAt} /> };

  const TABS: [string, string, number | undefined][] = [
    ['new', 'To review', info?.toReview], ['approved', 'Approved', info?.approved], ['skipped', 'Skipped', info?.skipped], ['all', 'All', info?.newJobs],
  ];
  const tab = TABS.some(([k]) => k === values.review) ? values.review : 'new';
  const tabs = TABS.map(([key, label, count]) => ({ key, label: `${label} ${n(count ?? 0)}` }));
  const show = { value: tab, onChange: (review: string) => patch({ review }), options: TABS.map(([value, label, count]) => ({ value, label, count: count ?? 0 })) };
  const panel = (variant: 'scraper' | 'jobs') => openId && (
    <JobPanel key={openId} id={openId} variant={variant} when={day === teamDay() ? 'today' : `on ${day}`} onClose={() => setOpenId(null)} onMove={(d) => setOpenId(stepJob(ids, openId, d))}
      onAdvance={() => setOpenId(stepJob(ids, openId, 1, true))} onChanged={changed} onReviewed={(id, status) => mark([id], status)}
      onDirty={(d) => { dirtyRef.current = d; setDirty(d); }} />
  );
  const groupToggle = (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={grouped} onChange={(e) => patch({ group: e.target.checked ? 'on' : 'off' })} />
      Group by company
    </label>
  );
  const matching = tab !== 'all' && (
    <>
      <button type="button" className={variant === 'jobs' ? 'link text-sm disabled:opacity-50' : 'btn'} disabled={busy || !total} onClick={() => setConfirmAll('skipped')}>Skip all {loaded ? n(total) : '…'} matching</button>
      <button type="button" className={variant === 'jobs' ? 'link text-sm disabled:opacity-50' : 'btn btn-primary'} disabled={busy || !total} onClick={() => setConfirmAll('approved')}>Approve all {loaded ? n(total) : '…'} matching</button>
    </>
  );
  const pagination = <Pagination info={data?.pagination} onPage={(page) => patch({ page: String(page) })} pageSize={Number(params.limit)}
    onPageSize={(limit) => patch({ limit: String(limit) })} label="Day jobs pagination" />;
  const rowProps: ReviewRowProps = { onOpen: openRow, selectedId: openId, busy, onReview: (status, ids) => void review(status, ids), decided: decidedMap };

  return (
    <div className="space-y-4">
      {variant === 'jobs' ? (
          <div className="space-y-4">
            <DayFilters key={filtersKey} compact show={show} trailing={<>{actions}{groupToggle}</>} values={values} patch={patch} sites={summary?.sites.map((s) => s.site) ?? []} />
            {selected.size > 0 && (
              <BulkBar count={selected.size} onClear={() => setSel({ key: dataKey, ids: new Set() })}>
                <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => review('approved', [...selected])}>Approve {selected.size}</button>
                <button type="button" className={SKIP_SM} disabled={busy} onClick={() => review('skipped', [...selected])}>Skip {selected.size}</button>
              </BulkBar>
            )}
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
              <ReviewTable jobs={jobs} loading={isLoading} error={error ? errText(error) : undefined} selected={selected} onSelect={select} {...rowProps}
                groups={grouped && <CompanyGroups key={dataKey} day={day} canSkipAll={tab !== 'all'} filters={dayReviewFilters(baseParams)} onChanged={changed}
                  onDecided={mark} onOpen={openRow} selectedId={openId} onIds={setGroupIds} rows={(groupJobs) => <ReviewRows jobs={groupJobs} {...rowProps} />} />} />
              <div className="lg:sticky lg:top-20">
                {panel('jobs') || <aside aria-label="Job details" className="panel p-5 text-sm text-body">Click a job to read it here.</aside>}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap gap-4">{matching}</span>
              {pagination}
            </div>
          </div>
      ) : (
      <Tabs tabs={tabs} value={tab} onChange={(review) => patch({ review })} ariaLabel="Review status">
        <div className="space-y-4">
          <DayFilters values={values} patch={patch} sites={summary?.sites.map((s) => s.site) ?? []} />
          {groupToggle}
          {grouped && <CompanyGroups day={day} canSkipAll={tab !== 'all'} filters={dayReviewFilters(baseParams)} extraColumns={[factsColumn, reviewColumn]} onChanged={changed}
            onOpen={setOpenId} selectedId={openId} onIds={setGroupIds} />}
          <div className="flex flex-col items-start gap-4 lg:flex-row">
            <div className="min-w-0 w-full flex-1">
              <JobsTable jobs={jobs} loading={isLoading} error={error ? errText(error) : undefined}
                selected={selected} onSelect={select} extraColumns={[factsColumn, reviewColumn]} onOpen={setOpenId} selectedId={openId} />
            </div>
            {panel('scraper')}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted">{selected.size} selected</span>
            <span className="flex flex-wrap gap-2">
              <button type="button" className="btn" disabled={busy || !selected.size} onClick={() => review('skipped', [...selected])}>Skip</button>
              <button type="button" className="btn" disabled={busy || !selected.size} onClick={() => review('approved', [...selected])}>Approve</button>
              {matching}
            </span>
          </div>
          {pagination}
        </div>
      </Tabs>
      )}
      {exporting && settings && (
        <ExportModal dayScope={dayScope} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { onExportClose?.(); void refreshSettings(); }}
          onExported={() => { void refreshSettings(); void mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-day-jobs' && k[1] === day); }} />
      )}
      <ConfirmDialog open={!!leaving} title="Discard changes?" body="You have unsaved edits to the open job." confirmLabel="Discard" tone="default"
        onCancel={() => { if (leaving?.filter) setFiltersKey((k) => k + 1); setLeaving(null); }}
        onConfirm={() => { const l = leaving; setLeaving(null); dirtyRef.current = false; setDirty(false); l?.fn(); }} />
      <ConfirmDialog
        open={confirmAll !== null}
        title={confirmAll === 'approved' ? 'Approve every matching job?' : 'Skip every matching job?'}
        body={<p>This marks all {n(total)} jobs matching the current tab and filters on {day}, not just this page. You can undo per job.</p>}
        confirmLabel={`${confirmAll === 'approved' ? 'Approve' : 'Skip'} ${n(total)} jobs`}
        tone="default"
        busy={busy}
        disabledReason={loaded ? undefined : 'Loading the matching jobs…'}
        onConfirm={() => confirmAll && loaded && review(confirmAll, 'matching')}
        onCancel={() => setConfirmAll(null)}
      />
    </div>
  );
}
