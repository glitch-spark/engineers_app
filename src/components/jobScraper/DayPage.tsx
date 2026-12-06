import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { DAY_URL_DEFAULTS, dayJobsParams, dayReviewFilters, parseUtc, teamDay } from '../../lib/jobScraperFilters';
import { notify } from '../../lib/notify';
import ConfirmDialog from '../ConfirmDialog';
import PageHeader from '../PageHeader';
import Pagination from '../Pagination';
import Tabs from '../Tabs';
import CompanyGroups from './CompanyGroups';
import SitesReport from './SitesReport';
import DayFilters from './DayFilters';
import { PILL_OK, PILL_PLAIN, PILL_WARN, aiLine } from './DaysList';
import ExportModal from './ExportModal';
import FactTags from './FactTags';
import JobPanel, { stepJob } from './JobPanel';
import { JobsTable, type ExtraColumn } from './JobsTable';
import RunDetail from './RunDetail';
import { isActive } from './runStatus';

const n = (x: number) => x.toLocaleString('en-US');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const REVIEW_PILL: Record<api.ReviewStatus, string> = { new: PILL_PLAIN, approved: PILL_OK, skipped: PILL_WARN };
const ACTION = 'rounded px-1.5 text-xs hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-50';
const DONE_LABEL: Record<api.ReviewStatus, string> = { new: 'back to review', approved: 'approved', skipped: 'skipped' };

function duration(from: string | null, to: string | null) {
  if (!from) return null;
  const mins = Math.max(0, Math.round(((to ? parseUtc(to) : new Date()).getTime() - parseUtc(from).getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} m` : `${mins} m`;
}

function DayHeader({ info, onExport, onChanged }: { info: api.ScrapeDay; onExport: () => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(false);
  const [picked, setPicked] = useState('');
  const s = info.scrape;
  const running = !!s && isActive(s);
  const parts = s ? [running ? `${s.sitesDone}/${s.sitesTotal} sites` : `${s.sitesTotal} sites`, duration(s.startedAt, s.finishedAt)] : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {s ? <span className={s.status === 'done' ? PILL_OK : running ? PILL_PLAIN : PILL_WARN}>scrape {s.status}</span> : <span className="text-muted">no scrape</span>}
        <span className="text-muted">{[...parts, `${n(info.newJobs)} new`, aiLine(info.ai)].filter(Boolean).join(' · ')}</span>
        {!!s?.limits.length && (
          <button type="button" className={PILL_WARN} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {s.limits.length} {s.limits.length === 1 ? 'limit' : 'limits'} ▾
          </button>
        )}
        {!!s?.runIds.length && (
          <>
            {s.runIds.length > 1 && (
              <select aria-label="Run" className="input" value={s.runIds.includes(picked) ? picked : s.runIds[0]} onChange={(e) => setPicked(e.target.value)}>
                {s.runIds.map((id, i) => <option key={id} value={id}>{i === 0 ? 'Latest run' : `Run ${s.runIds.length - i}`}</option>)}
              </select>
            )}
            <button type="button" className="btn" onClick={() => setPanel(true)}>Run details ▾</button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" className="btn" onClick={onExport}>Export filtered…</button>
        {info.approved > 0 ? (
          <Link className="btn btn-primary" to={`/job-applies?day=${encodeURIComponent(info.day)}`}>Start Job Applies ({n(info.approved)} approved)</Link>
        ) : (
          <button type="button" className="btn btn-primary" disabled title="Approve some jobs first, then start Job Applies from this day">Start Job Applies (0 approved)</button>
        )}
        <span className="text-muted">Sheet tab: auto-updated</span>
      </div>
      {panel && s && <RunDetail runId={s.runIds.includes(picked) ? picked : s.runIds[0]} onClose={() => setPanel(false)} onChanged={onChanged} />}
      {open && s && <ul className="list-disc pl-5 text-xs text-muted">{s.limits.map((l) => <li key={l}>{l}</li>)}</ul>}
    </div>
  );
}

/** `/job-scraper/days/:day`: one person reviews the day's new jobs for the team. */
export default function DayPage() {
  const { day = '' } = useParams();
  const { mutate } = useSWRConfig();
  const [values, patch] = useUrlFilters(DAY_URL_DEFAULTS);
  const baseParams = useMemo(() => dayJobsParams(values), [values]);
  const grouped = values.group !== 'off';
  const params = useMemo(() => (grouped ? { ...baseParams, groups: 'hide' } : baseParams), [baseParams, grouped]);
  const paramsKey = JSON.stringify(params);

  const { data: info, error: infoError } = useSWR(['job-scraper-day', day] as const, () => api.getScrapeDay(day), {
    refreshInterval: (d) => (d?.scrape && isActive(d.scrape) ? 5000 : 0),
  });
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
  const [exportDay, setExportDay] = useState(''); // the day the modal was opened for; another day closes it
  const exporting = exportDay === day;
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
  const [groupIds, setGroupIds] = useState<string[]>([]); // expanded company group, shown above the list
  const ids = [...groupIds, ...jobs.map((j) => j.id)];

  const refreshDay = () => {
    void mutate((k) => Array.isArray(k) && ((String(k[0]).startsWith('job-scraper-day') && k[1] === day) || k[0] === 'job-scraper-job'));
    void mutate('job-scraper-days');
  };

  async function review(status: api.ReviewStatus, ids: string[] | 'matching') {
    setBusy(true);
    try {
      const r = await api.reviewDayJobs(day, ids === 'matching' ? { status, filters: dayReviewFilters(params) } : { status, ids });
      notify.success(`${n(r.updated)} ${r.updated === 1 ? 'job' : 'jobs'} ${DONE_LABEL[status]}`);
      setSel({ key: dataKey, ids: new Set() });
      refreshDay();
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

  const tabs = [
    { key: 'new', label: `To review ${n(info?.toReview ?? 0)}` },
    { key: 'approved', label: `Approved ${n(info?.approved ?? 0)}` },
    { key: 'skipped', label: `Skipped ${n(info?.skipped ?? 0)}` },
    { key: 'all', label: `All ${n(info?.newJobs ?? 0)}` },
  ];
  const tab = tabs.some((t) => t.key === values.review) ? values.review : 'new';

  return (
    <div className="space-y-4">
      <PageHeader title={day} backTo="/job-scraper" />
      {info && <DayHeader key={day} info={info} onExport={() => setExportDay(day)} onChanged={() => void mutate(['job-scraper-day', day])} />}
      {infoError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load this day: {errText(infoError)}</p>}
      <SitesReport day={day} />
      <Tabs tabs={tabs} value={tab} onChange={(review) => patch({ review })} ariaLabel="Review status">
        <div className="space-y-4">
          <DayFilters values={values} patch={patch} sites={summary?.sites.map((s) => s.site) ?? []} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={grouped} onChange={(e) => patch({ group: e.target.checked ? 'on' : 'off' })} />
            Group by company
          </label>
          {grouped && <CompanyGroups day={day} canSkipAll={tab !== 'all'} filters={dayReviewFilters(baseParams)} extraColumns={[factsColumn, reviewColumn]} onChanged={refreshDay}
            onOpen={setOpenId} selectedId={openId} onIds={setGroupIds} />}
          <div className="flex flex-col items-start gap-4 lg:flex-row">
            <div className="min-w-0 w-full flex-1">
              <JobsTable jobs={jobs} loading={isLoading} error={error ? errText(error) : undefined}
                selected={selected} onSelect={select} extraColumns={[factsColumn, reviewColumn]} onOpen={setOpenId} selectedId={openId} />
            </div>
            {openId && <JobPanel key={openId} id={openId} when={day === teamDay() ? 'today' : `on ${day}`} onClose={() => setOpenId(null)} onMove={(d) => setOpenId(stepJob(ids, openId, d))}
              onAdvance={() => setOpenId(stepJob(ids, openId, 1, true))} onChanged={refreshDay} />}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted">{selected.size} selected</span>
            <span className="flex flex-wrap gap-2">
              <button type="button" className="btn" disabled={busy || !selected.size} onClick={() => review('skipped', [...selected])}>Skip</button>
              <button type="button" className="btn" disabled={busy || !selected.size} onClick={() => review('approved', [...selected])}>Approve</button>
              {tab !== 'all' && (
                <>
                  <button type="button" className="btn" disabled={busy || !total} onClick={() => setConfirmAll('skipped')}>Skip all {loaded ? n(total) : '…'} matching</button>
                  <button type="button" className="btn btn-primary" disabled={busy || !total} onClick={() => setConfirmAll('approved')}>Approve all {loaded ? n(total) : '…'} matching</button>
                </>
              )}
            </span>
          </div>
          <Pagination info={data?.pagination} onPage={(page) => patch({ page: String(page) })} pageSize={Number(params.limit)}
            onPageSize={(limit) => patch({ limit: String(limit) })} label="Day jobs pagination" />
        </div>
      </Tabs>
      {exporting && settings && (
        <ExportModal dayScope={dayScope} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { setExportDay(''); void refreshSettings(); }}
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
