import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/useAuth';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { DAY_CLEAR_KEYS, DAY_URL_DEFAULTS, dayJobsParams, dayReviewFilters, teamDay, type DayKey } from '../../lib/jobScraperFilters';
import { useRememberedFilters } from '../../lib/useRememberedFilters';
import { notify } from '../../lib/notify';
import Pagination from '../Pagination';
import CompanyGroups from './CompanyGroups';
import DayFilters from './DayFilters';
import ConfirmDialog from '../ConfirmDialog';
import ExportModal from './ExportModal';
import JobPanel, { stepJob } from './JobPanel';
import ReviewTable, { BulkBar, ReviewRows, type ReviewRowProps } from './ReviewTable';
import { APPROVE_SM, SKIP_SM } from './reviewFacts';
import type { DiscardGuard } from './useDiscardGuard';

const n = (x: number) => x.toLocaleString('en-US');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DONE_LABEL: Record<api.ReviewStatus, string> = { new: 'back to review', approved: 'approved', skipped: 'skipped' };

/** One person reviews the day's new jobs for the team: filters, one Job · Fit · Posted · Decision table, bulk approve/skip, job panel, export. */
/** To review's filters a person keeps between visits (Show and Group by company too; not the page). */
const REMEMBERED: readonly DayKey[] = [...DAY_CLEAR_KEYS, 'review', 'group'];

export default function DayReview({ day, onApproved, exporting = false, onExportClose, actions, leading, discard }: {
  day: string;
  /** The page's unsaved-edits guard (it renders the dialog and guards its own tabs too). */
  discard: DiscardGuard;
  /** Page actions (the "More actions" menu) at the end of the filter row, before Group by company. */
  actions?: ReactNode;
  /** Page controls at the start of the filter row (the Jobs page's Day picker). */
  leading?: ReactNode;
  onApproved?: () => void;
  /** The page's "Export filtered…" button opens the modal; it lives here because it needs the filters. */
  exporting?: boolean;
  onExportClose?: () => void;
}) {
  const { mutate } = useSWRConfig();
  const [values, rawPatch] = useUrlFilters(DAY_URL_DEFAULTS);
  // Panel with unsaved edits: ask before anything that would drop it (another row, filter, tab, page).
  const { guard, onDirty, filtersKey } = discard;
  const patch: typeof rawPatch = useCallback((p) => guard(() => rawPatch(p), true), [guard, rawPatch]);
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

  // Selection belongs to one day + filter set + page; any change drops it (also when changed back).
  const [sel, setSel] = useState<{ key: string; ids: Set<string> }>({ key: dataKey, ids: new Set() });
  if (sel.key !== dataKey) setSel({ key: dataKey, ids: new Set() });
  const selected = sel.key === dataKey ? sel.ids : new Set<string>();
  const [busy, setBusy] = useState(false);
  const me = useAuth().user;
  const isAdmin = me?.role === 'admin';
  // The person's last filters come back after a reload, another tab or day, or the sidebar (per browser and person).
  useRememberedFilters(`jobs-review-filters:${me?.id ?? ''}`, REMEMBERED, values, DAY_URL_DEFAULTS, rawPatch);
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
  const [groupJobs, setGroupJobs] = useState<api.DayJob[]>([]);
  const ids = [...groupIds, ...jobs.map((j) => j.id)];
  // id → url for every job seen under this day + filters, so a selection survives collapsing its company group.
  const urls = useRef<{ key: string; map: Map<string, string | null> }>({ key: dataKey, map: new Map() });
  if (urls.current.key !== dataKey) urls.current = { key: dataKey, map: new Map() };
  for (const j of [...groupJobs, ...jobs]) urls.current.map.set(j.id, j.url);
  const urlOf = urls.current.map;

  const refreshDay = () => {
    void mutate((k) => Array.isArray(k) && ((String(k[0]).startsWith('job-scraper-day') && k[1] === day) || k[0] === 'job-scraper-job'));
    void mutate('job-scraper-days');
    void mutate((k) => Array.isArray(k) && k[0] === 'jobs-days'); // the Day picker's "N to review"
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

  const TABS: [string, string, number | undefined][] = [
    ['new', 'To review', info?.toReview], ['approved', 'Approved', info?.approved], ['skipped', 'Skipped', info?.skipped], ['all', 'All', info?.newJobs],
  ];
  const tab = TABS.some(([k]) => k === values.review) ? values.review : 'new';
  const show = { value: tab, onChange: (review: string) => patch({ review }), options: TABS.map(([value, label, count]) => ({ value, label, count: count ?? 0 })) };
  const panel = openId && (
    <JobPanel key={openId} id={openId} when={day === teamDay() ? 'today' : `on ${day}`} onClose={() => setOpenId(null)} onMove={(d) => setOpenId(stepJob(ids, openId, d))}
      onAdvance={() => setOpenId(stepJob(ids, openId, 1, true))} onChanged={changed} onReviewed={(id, status) => mark([id], status)}
      onDirty={onDirty} />
  );
  const groupToggle = (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={grouped} onChange={(e) => patch({ group: e.target.checked ? 'on' : 'off' })} />
      Group by company
    </label>
  );
  const matching = tab !== 'all' && (
    <>
      <button type="button" className="link text-sm disabled:opacity-50" disabled={busy || !total} onClick={() => setConfirmAll('skipped')}>Skip all {loaded ? n(total) : '…'} matching</button>
      <button type="button" className="link text-sm disabled:opacity-50" disabled={busy || !total} onClick={() => setConfirmAll('approved')}>Approve all {loaded ? n(total) : '…'} matching</button>
    </>
  );
  const pagination = <Pagination info={data?.pagination} onPage={(page) => patch({ page: String(page) })} pageSize={Number(params.limit)}
    onPageSize={(limit) => patch({ limit: String(limit) })} label="Day jobs pagination" />;
  const rowProps: ReviewRowProps = { onOpen: openRow, selectedId: openId, busy, onReview: (status, ids) => void review(status, ids), decided: decidedMap };

  return (
    <div className="space-y-4">
      <DayFilters key={filtersKey} leading={leading} show={show} trailing={<>{actions}{groupToggle}</>} values={values} patch={patch} sources={data?.sourceCounts} />
      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSel({ key: dataKey, ids: new Set() })} urls={[...selected].map((id) => urlOf.get(id))}>
          <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => review('approved', [...selected])}>Approve {selected.size}</button>
          <button type="button" className={SKIP_SM} disabled={busy} onClick={() => review('skipped', [...selected])}>Skip {selected.size}</button>
        </BulkBar>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        <ReviewTable jobs={jobs} loading={isLoading} error={error ? errText(error) : undefined} selected={selected} onSelect={select} {...rowProps}
          groups={grouped && <CompanyGroups key={dataKey} day={day} canSkipAll={tab !== 'all'} filters={dayReviewFilters(baseParams)} onChanged={changed}
            onDecided={mark} onIds={setGroupIds} onJobs={setGroupJobs} rows={(gj) => <ReviewRows jobs={gj} {...rowProps} />} />} />
        <div className="lg:sticky lg:top-20">
          {panel || <aside aria-label="Job details" className="panel p-5 text-sm text-body">Click a job to read it here.</aside>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap gap-4">{matching}</span>
        {pagination}
      </div>
      {exporting && settings && (
        <ExportModal dayScope={dayScope} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { onExportClose?.(); void refreshSettings(); }}
          onExported={() => { void refreshSettings(); void mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-day-jobs' && k[1] === day); }} />
      )}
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
