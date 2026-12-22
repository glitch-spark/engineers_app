import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/useAuth';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { DAY_CLEAR_KEYS, DAY_URL_DEFAULTS, TEAM_KEYS, dayCanClear, dayJobsParams, dayReviewFilters, teamDay, type DayKey, type DayUrlValues } from '../../lib/jobScraperFilters';
import { useRememberedFilters } from '../../lib/useRememberedFilters';
import { useTeamFilters } from '../../lib/useTeamFilters';
import { formatDateTime } from '../../lib/dates';
import { Lock } from 'lucide-react';
import { notify } from '../../lib/notify';
import Button from '../Button';
import Modal from '../Modal';
import Pagination from '../Pagination';
import { ErrorState, LoadingState } from '../states';
import BadCompaniesFilter from './BadCompaniesFilter';
import BadSitesFilter from './BadSitesFilter';
import CompanyGroups from './CompanyGroups';
import DayFilters, { Dropdown, ROW } from './DayFilters';
import ReviewProgress from './ReviewProgress';
import ReviewersPanel from './ReviewersPanel';
import { useConfirmDialog } from '../useConfirmDialog';
import ExportModal from './ExportModal';
import ExportLinksDialog from './ExportLinksDialog';
import JobPanel, { stepJob } from './JobPanel';
import ReviewTable, { BulkBar, ReviewRows, type ReviewRowProps } from './ReviewTable';
import type { DiscardGuard } from './useDiscardGuard';

const n = (x: number) => x.toLocaleString('en-US');
const DONE_LABEL: Record<api.ReviewStatus, string> = {
  new: 'back to review', proposed: 'approved · waiting for the final check', approved: 'approved · on To tailor', skipped: 'skipped',
};
/** What an empty list says per Show pick (no filters on). */
const EMPTY: Record<string, string> = {
  new: 'Nothing left to review on this day', approved: 'No approved jobs on this day', skipped: 'No skipped jobs on this day', all: 'No jobs on this day',
};
const LINK_BTN = 'link text-sm disabled:cursor-not-allowed disabled:opacity-50';

/** One person reviews the day's new jobs for the team: filters, one Job · Fit · Posted · Decision table, bulk approve/skip, job panel, export. */
/** To review's filters a person keeps between visits (Show and Group by company too; not the page). The team filters
 *  come from the server (useTeamFilters), so they're not remembered per person. */
const REMEMBERED: readonly DayKey[] = [...DAY_CLEAR_KEYS.filter((k) => !TEAM_KEYS.includes(k)), 'review', 'group'];
const SHOW_PICKS = ['new', 'skipped', 'all'];
const teamPart = (p: Partial<DayUrlValues>) => {
  const team: Partial<DayUrlValues> = {};
  const own: Partial<DayUrlValues> = {};
  for (const [k, v] of Object.entries(p) as [DayKey, string | undefined][]) (TEAM_KEYS.includes(k) ? team : own)[k] = v;
  return [team, own] as const;
};

export default function DayReview({ day, onApproved, onReviewCount, exporting = false, onExportClose, actions, leading, discard }: {
  day: string;
  /** The to-review count under the current filters (the page's To review tab pill); undefined until known. */
  onReviewCount?: (count: number | undefined) => void;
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
  const [urlValues, rawPatch] = useUrlFilters(DAY_URL_DEFAULTS);
  // The team's filters (a review lead sets them for everyone) win over the link's; search, Show, Source stay personal.
  const team = useTeamFilters();
  const teamValues = team.values;
  const values = useMemo(() => {
    const v = teamValues ? { ...urlValues, ...teamValues } : urlValues;
    // Show: To review, Skipped or All; approved jobs have their own step (an old ?review=approved link lands on To review)
    return SHOW_PICKS.includes(v.review) ? v : { ...v, review: 'new' };
  }, [urlValues, teamValues]);
  // Panel with unsaved edits: ask before anything that would drop it (another row, filter, tab, page).
  const { guard, onDirty, filtersKey } = discard;
  const { canEdit: teamCanEdit, save: saveTeam } = team;
  const patch: typeof rawPatch = useCallback((p) => guard(() => {
    const [teamChange, own] = teamPart(p);
    if (!teamValues || !Object.keys(teamChange).length) return rawPatch(p);
    if (teamCanEdit) {
      const next = { ...teamValues };
      for (const [k, v] of Object.entries(teamChange) as [DayKey, string | undefined][]) next[k] = v ?? DAY_URL_DEFAULTS[k];
      void saveTeam(next);
    }
    rawPatch({ page: undefined, ...own }); // a new team filter starts at page 1
  }, true), [guard, rawPatch, teamValues, teamCanEdit, saveTeam]);
  const baseParams = useMemo(() => dayJobsParams(values), [values]);
  const grouped = values.group !== 'off';
  const me = useAuth().user;
  // The day's hand-out (who got how many links), under the team's filters only; polled like the list.
  const teamParams = useMemo(() => {
    const { q: _q, review: _r, source: _s, sort: _so, page: _p, limit: _l, ...rest } = baseParams;
    return rest;
  }, [baseParams]);
  const { data: planInfo, error: planError } = useSWR(['review-plan', day, JSON.stringify(teamParams)] as const,
    () => api.getReviewPlan(day, teamParams), { refreshInterval: 30_000, revalidateOnFocus: true, keepPreviousData: true, shouldRetryOnError: false });
  const plan = planInfo?.plan ?? null;
  // Assigned to: your own links while you have some left that day, else everyone's, unless you picked.
  // Your own links while you have some left; once they are done, everyone's (the rest of the day's jobs to review).
  const mineLeft = (me?.id && plan?.people.find((p) => p.id === me.id)?.left) || 0;
  const assignee = values.assignee || (mineLeft > 0 ? 'me' : 'all');
  const listFilters = useMemo(() => (assignee === 'all' ? baseParams : { ...baseParams, assignee }), [baseParams, assignee]);
  const params = useMemo(() => (grouped ? { ...listFilters, groups: 'hide' } : listFilters), [listFilters, grouped]);
  const paramsKey = JSON.stringify(params);

  const { data: info } = useSWR(['job-scraper-day', day] as const, () => api.getScrapeDay(day));
  const dataKey = `${day}|${paramsKey}`;
  // keepPreviousData shows the last list while the next loads; `loaded` says whether `data` is for the current day + filters.
  // wait for the team filters (or their failure) so the first list isn't one with the wrong filters
  const teamSettled = team.settled && (!!planInfo || !!planError);
  const { data, error, isLoading, isValidating, mutate: reload } = useSWR(teamSettled ? ['job-scraper-day-jobs', day, paramsKey] as const : null,
    () => api.listDayJobs(day, params).then((r) => ({ ...r, key: dataKey })), { keepPreviousData: true });
  const loaded = data?.key === dataKey;
  // This filter's list failed: its error replaces the rows (never the previous filter's rows, nor "No jobs match").
  const failed = !!error && !loaded;

  // Selection belongs to one day + filter set + page; any change drops it (also when changed back).
  const [sel, setSel] = useState<{ key: string; ids: Set<string> }>({ key: dataKey, ids: new Set() });
  if (sel.key !== dataKey) setSel({ key: dataKey, ids: new Set() });
  const selected = sel.key === dataKey ? sel.ids : new Set<string>();
  // One review at a time (a double click sends one request): `busy` names it, so the pressed button spins.
  const [busy, setBusy] = useState<string | null>(null);
  const [linkIds, setLinkIds] = useState<string[] | null>(null); // Export to sheet: the jobs ticked when it opened
  const [handingOut, setHandingOut] = useState(0); // the Reviewers panel (leads): 0 = closed, else which opening
  const busyRef = useRef<string | null>(null);
  const isAdmin = me?.role === 'admin';
  // The person's last filters come back after a reload, another tab or day, or the sidebar (per browser and person).
  useRememberedFilters(`jobs-review-filters:${me?.id ?? ''}`, REMEMBERED, values, DAY_URL_DEFAULTS, rawPatch);
  const { data: settings, error: settingsError, mutate: refreshSettings, isValidating: settingsLoading } = useSWR('job-scraper-settings', api.getScraperSettings);
  const dayScope = useMemo(() => ({ day, filters: dayReviewFilters(listFilters) }), [day, listFilters]);
  const [confirmAll, confirmAllDialog] = useConfirmDialog();
  const jobs = failed ? [] : data?.jobs ?? [];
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

  function reviewed(asked: api.ReviewStatus, ids: string[], r: { updated: number; status?: api.ReviewStatus }) {
    // what the server stored: a reviewer's Approve is "proposed" (waits on the Approved step); an older server says nothing
    const status = r.status ?? asked;
    notify.success(`${n(r.updated)} ${r.updated === 1 ? 'job' : 'jobs'} ${DONE_LABEL[status]}`);
    mark(ids, status);
    setSel({ key: dataKey, ids: new Set() });
    refreshDay();
    if (status === 'approved') onApproved?.();
  }

  async function review(status: api.ReviewStatus, ids: string[], key: string) {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try {
      reviewed(status, ids, await api.reviewDayJobs(day, { status, ids }));
    } catch (e) {
      notify.error(e);
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }

  // Every job matching the tab and filters, not just this page: asked first, in the app's dialog, which keeps the
  // request's progress and shows a failure with the button still there to try again.
  async function reviewAll(status: api.ReviewStatus) {
    if (busyRef.current) return;
    const count = n(total);
    const shown = jobs.map((j) => j.id);
    await confirmAll({
      title: status === 'approved' ? 'Approve every matching job?' : 'Skip every matching job?',
      body: <p>This marks all {count} jobs matching the current tab and filters on {day}, not just this page. You can undo per job.</p>,
      confirmLabel: `${status === 'approved' ? 'Approve' : 'Skip'} ${count} jobs`,
      tone: 'default',
      disabledReason: loaded ? undefined : 'Loading the matching jobs…',
      action: async () => {
        busyRef.current = 'matching';
        setBusy('matching');
        try {
          reviewed(status, shown, await api.reviewDayJobs(day, { status, filters: dayReviewFilters(params) }));
        } finally {
          busyRef.current = null;
          setBusy(null);
        }
      },
    });
  }

  // Show's counts follow the filters (not the Show pick or grouping), like the list; while new filters load the last
  // counts stay. Before the list answers, or from a server without them, the day's own totals.
  const rc = failed || !data?.key.startsWith(`${day}|`) ? undefined : data.reviewCounts;
  const counts = rc ? { toReview: rc.new, approved: rc.approved, skipped: rc.skipped, newJobs: rc.all } : info;
  const toReviewCount = counts?.toReview;
  useEffect(() => { onReviewCount?.(toReviewCount); }, [toReviewCount, onReviewCount]);
  const TABS: [string, string, number | undefined][] = [
    // approved jobs have their own step (Approved, then To tailor), so Show doesn't offer them
    ['new', 'To review', counts?.toReview], ['skipped', 'Skipped', counts?.skipped], ['all', 'All', counts?.newJobs],
  ];
  const tab = TABS.some(([k]) => k === values.review) ? values.review : 'new';
  // A count not loaded yet shows as "…", not as 0.
  const show = { value: tab, onChange: (review: string) => patch({ review }), options: TABS.map(([value, label, count]) => ({ value, label, count })) };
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
  // Nothing to act on (an empty list, or one that failed to load): no "Approve all 0 matching".
  const matching = tab !== 'all' && !failed && !(loaded && total === 0) && (
    <>
      <button type="button" className={LINK_BTN} disabled={busy !== null || !total} onClick={() => void reviewAll('skipped')}>Skip all {loaded ? n(total) : '…'} matching</button>
      <button type="button" className={LINK_BTN} disabled={busy !== null || !total} onClick={() => void reviewAll('approved')}>Approve all {loaded ? n(total) : '…'} matching</button>
    </>
  );
  const pagination = <Pagination info={data?.pagination} loading={!loaded} onPage={(page) => patch({ page: String(page) })} pageSize={Number(params.limit)}
    onPageSize={(limit) => patch({ limit: String(limit) })} label="Day jobs pagination" />;
  const rowProps: ReviewRowProps = {
    onOpen: openRow, selectedId: openId, busy, onReview: (status, ids) => void review(status, ids, `${status}:${ids[0]}`), decided: decidedMap,
    // an older server sends no lead flag and lets anyone undo: only an explicit `false` hides Undo on To tailor jobs
    showAssignee: assignee === 'all', canUndoApproved: me?.canLeadReview !== false,
  };
  // Assigned to (personal): everyone's, mine, nobody's, or one reviewer's, with the counts under the other filters.
  const who = loaded ? data.assigneeCounts : undefined;
  const whoCount = (k: string) => (who ? who[k] ?? 0 : undefined);
  const assignOptions: { value: string; label: string; count?: number }[] = [
    { value: 'all', label: 'Everyone', count: who ? Object.values(who).reduce((a, b) => a + b, 0) : undefined },
    { value: 'me', label: 'Me', count: me?.id ? whoCount(me.id) : undefined },
    { value: 'none', label: 'Unassigned', count: whoCount('none') },
    ...(plan?.people ?? []).filter((p) => p.id !== me?.id).map((p) => ({ value: p.id, label: p.name, count: whoCount(p.id) })),
  ];
  const assignedTo = (plan || values.assignee) && (
    <Dropdown single label="Assigned to" value={assignOptions.find((o) => o.value === assignee)?.label ?? 'Someone'}>
      {assignOptions.map((o) => (
        <label key={o.value} className={ROW}>
          <input type="radio" name={`${day}-assignee`} value={o.value} checked={assignee === o.value} onChange={() => patch({ assignee: o.value })} />
          {o.label} <span className="ml-auto text-muted">{o.count === undefined ? '…' : n(o.count)}</span>
        </label>
      ))}
    </Dropdown>
  );
  const clearFilters = () => patch(Object.fromEntries(DAY_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<DayUrlValues>);
  const empty = dayCanClear(values) ? (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium text-strong">No jobs match these filters</span>
      <button type="button" className="link" onClick={clearFilters}>Clear filters</button>
    </div>
  ) : <p className="text-sm text-muted">{EMPTY[tab]}</p>;

  return (
    <div className="space-y-4">
      <DayFilters key={filtersKey} leading={leading} show={show}
        trailing={<>{me?.canLeadReview && <Button variant="outline" size="sm" onClick={() => setHandingOut((k) => k + 1)}>Reviewers…</Button>}{actions}{groupToggle}</>} values={values} patch={patch} sources={data?.sourceCounts}
        locked={teamValues && !teamCanEdit ? `Set by ${team.by ?? 'a review lead'} for the team` : undefined} assigned={assignedTo || undefined}
        badSites={<>
          <BadSitesFilter counts={loaded ? data.badSiteCounts : undefined} onChanged={refreshDay} />
          <BadCompaniesFilter counts={loaded ? data.badCompanyCounts : undefined} onChanged={refreshDay} />
        </>} />
      {teamValues ? (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Lock size={12} aria-hidden />
          {teamCanEdit
            ? `Your filter changes apply to the whole team${team.by ? ` · last set by ${team.by}${team.at ? `, ${formatDateTime(team.at)}` : ''}` : ''}`
            : `Filters set by ${team.by ?? 'a review lead'}${team.at ? ` · ${formatDateTime(team.at)}` : ''} for the whole team`}
        </p>
      ) : team.error ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
          Couldn&apos;t load the team filters. Showing your own filters for now.
          <button type="button" className={LINK_BTN} disabled={team.retrying} onClick={team.retry}>Retry</button>
        </p>
      ) : null}
      {plan && <ReviewProgress plan={plan} meId={me?.id} current={assignee} onPick={(a) => patch({ assignee: a })} />}
      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSel({ key: dataKey, ids: new Set() })} urls={[...selected].map((id) => urlOf.get(id))}>
          <Button variant="success" size="sm" busy={busy === 'bulk-approved'} busyLabel="Approving…" disabled={busy !== null}
            onClick={() => void review('approved', [...selected], 'bulk-approved')}>Approve {selected.size}</Button>
          <Button variant="outline" size="sm" busy={busy === 'bulk-skipped'} busyLabel="Skipping…" disabled={busy !== null}
            onClick={() => void review('skipped', [...selected], 'bulk-skipped')}>Skip {selected.size}</Button>
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setLinkIds([...selected])}>Export to sheet</Button>
        </BulkBar>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-2">
          <ReviewTable jobs={jobs} loading={isLoading || !teamSettled} refreshing={!!data && !loaded && !error} error={failed ? error : undefined}
            onRetry={() => void reload()} retrying={isValidating} empty={empty} selected={selected} onSelect={select} {...rowProps}
            groups={grouped && !failed && <CompanyGroups key={dataKey} day={day} canSkipAll={tab !== 'all'} filters={dayReviewFilters(listFilters)} onChanged={changed}
              onDecided={mark} onIds={setGroupIds} onJobs={setGroupJobs} rows={(gj) => <ReviewRows jobs={gj} {...rowProps} />} />} />
          {loaded && error && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
              Couldn't refresh the list. The rows above may be out of date.
              <button type="button" className={LINK_BTN} disabled={isValidating} onClick={() => void reload()}>Retry</button>
            </p>
          )}
        </div>
        <div className="lg:sticky lg:top-20">
          {panel || <aside aria-label="Job details" className="panel p-5 text-sm text-body">Click a job to read it here.</aside>}
        </div>
      </div>
      {!failed && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap gap-4">{matching}</span>
          {pagination}
        </div>
      )}
      {linkIds && <ExportLinksDialog day={day} ids={linkIds} filters={dayScope.filters} serviceAccount={settings?.serviceAccount ?? null} onClose={() => setLinkIds(null)} />}
      {exporting && (settings ? (
        <ExportModal dayScope={dayScope} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { onExportClose?.(); void refreshSettings(); }}
          onExported={() => { void refreshSettings(); void mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-day-jobs' && k[1] === day); }} />
      ) : (
        // The menu item opens at once: the dialog waits for the sheet settings (and says so if they fail).
        <Modal open title="Export to master sheet" size="sm" onClose={() => onExportClose?.()}
          footer={<Button variant="outline" onClick={() => onExportClose?.()}>Cancel</Button>}>
          {settingsError
            ? <ErrorState compact title="Couldn't load the sheet settings" error={settingsError} onRetry={() => void refreshSettings()} retrying={settingsLoading} />
            : <LoadingState size="sm" label="Loading the sheet settings…" />}
        </Modal>
      ))}
      {confirmAllDialog}
      {handingOut > 0 && (
        // keyed per opening: the numbers start from the day's hand-out each time
        <ReviewersPanel key={handingOut} open day={day} info={planInfo} filters={dayReviewFilters(teamParams)} onClose={() => setHandingOut(0)}
          onStarted={() => { void mutate((k) => Array.isArray(k) && k[0] === 'review-plan' && k[1] === day); refreshDay(); }} />
      )}
    </div>
  );
}
