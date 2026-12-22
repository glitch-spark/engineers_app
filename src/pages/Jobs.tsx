import { useCallback, useId, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Lock, Plus, Settings } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import {
  type JobDay, type JobsStep, getJobsSettings, getReviewPlan, listDayJobs, getScrapeDay, listAccounts, listJobDays, listJobAppliesResumeModels, syncJobDay, syncJobs,
} from '../api/endpoints';
import ActionMenu from '../components/ActionMenu';
import Button from '../components/Button';
import { SkeletonText } from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import SidePanel from '../components/SidePanel';
import { LoadingState } from '../components/states';
import DayReview from '../components/jobScraper/DayReview';
import DayFilters, { Dropdown, ROW } from '../components/jobScraper/DayFilters';
import BadCompaniesFilter from '../components/jobScraper/BadCompaniesFilter';
import BadSitesFilter from '../components/jobScraper/BadSitesFilter';
import ScraperControls from '../components/jobScraper/ScraperControls';
import { useDiscardGuard } from '../components/jobScraper/useDiscardGuard';
import ImportSheetDialog from '../components/jobs/ImportSheetDialog';
import ManualImportDialog from '../components/jobs/ManualImportDialog';
import SettingsBar from '../components/jobs/SettingsBar';
import SettingsDrawer from '../components/jobs/SettingsDrawer';
import StepTable from '../components/jobs/StepTable';
import DaysOverview from '../components/jobs/DaysOverview';
import ApprovedList from '../components/jobs/ApprovedList';
import StepTabs, { API_STEP, STEPS, type Step } from '../components/jobs/StepTabs';
import { SKIP_SM } from '../components/jobScraper/reviewFacts';
import { formatDate } from '../lib/dates';
import { DAY_URL_DEFAULTS, dayJobsParams, teamDay } from '../lib/jobScraperFilters';
import { useTeamFilters } from '../lib/useTeamFilters';
import { useAuth } from '../auth/useAuth';
import { friendlyMessage, notify } from '../lib/notify';

const NO_REVALIDATE = { revalidateOnFocus: false, revalidateOnReconnect: false } as const;
const NOOP = () => {};
const TEAM_LOCKED = 'Change these on To review';
const isStep = (s: string | null): s is Step => STEPS.includes(s as Step);
/** Old step names in links: `tailored` was "Resumes ready", now To prepare. */
const LEGACY_STEP: Record<string, Step> = { tailored: 'prepare' };
/** The Jobs-page keys a sync or an approve can move: the days list (picker hints, pills) and the step tables. */
const MOVED = (k: unknown) => Array.isArray(k) && (k[0] === 'jobs-days' || k[0] === 'jobs-table');
const STEP_ORDER = [['ready', 'ready'], ['tailored', 'prepare'], ['ready_to_apply', 'ready-to-apply'], ['applied', 'applied']] as const;

/** The newest day with jobs to review, else the newest day; null while the days list loads. */
export function defaultReviewDay(days: JobDay[] | undefined, failed: boolean): string | null {
  if (!days) return failed ? teamDay() : null;
  return (days.find((d) => d.toReview > 0) ?? days[0])?.day ?? teamDay();
}

/**
 * `/jobs` is the days list; `?day=` opens that day's pipeline: step tabs To review │ To tailor │ To prepare │ To apply │ Applied
 * (`?step=`, default the first with work). A table step always has a day (else the days list); `?step=review` alone takes the
 * newest day with jobs to review. Opening the page syncs the retained days' approved jobs into the caller's runs (no AI).
 */
export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const { mutate } = useSWRConfig();
  const [scraper, setScraper] = useState(false);
  const [importing, setImporting] = useState(false);
  const [addingManual, setAddingManual] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [profile, setProfile] = useState('');
  const id = useId();
  const discard = useDiscardGuard(); // an open job (Review) may have unsaved edits

  const raw = params.get('step');
  const rawStep: Step | null = isStep(raw) ? raw : LEGACY_STEP[raw ?? ''] ?? null;
  const dayParam = params.get('day') ?? '';
  const listMode = !rawStep && !dayParam; // `/jobs`: the days list; `?day=` opens that day's pipeline

  const { data: days, error: daysError } = useSWR(['jobs-days'], () => listJobDays(30), NO_REVALIDATE);
  const { error: syncError, mutate: retrySync, isValidating: syncing } = useSWR(['jobs-sync-all'], syncJobs, {
    ...NO_REVALIDATE, shouldRetryOnError: false, onSuccess: (r) => { if (r.added || r.changed) void mutate(MOVED); },
  });
  // `?day=` alone opens the first step with work: To review, else the first of To tailor / To prepare / To apply / Applied.
  const dayRow = days?.find((d) => d.day === dayParam);
  const firstWork = !dayRow || dayRow.toReview > 0 ? 'review' : STEP_ORDER.find(([k]) => dayRow.mine[k])?.[1] ?? 'review';
  const step: Step = rawStep ?? firstWork;
  const pending = !rawStep && !!dayParam && !days && !daysError;
  // To review and Approved are the day's review steps (not run tables): without ?day= they take the newest day with work
  const reviewLike = step === 'review' || step === 'approved';
  // a table step shows its own day (always in ?day=), so its To review / Approved pills are that day's too
  const reviewDay = dayParam || defaultReviewDay(days, !!daysError);
  const filterDay = reviewLike ? '' : dayParam;
  // Several people review at once: while a day's To tailor (or a later step) is open, bring in what others approved
  // and edited on To review every 30 s and on focus (no AI; the server answers fast), and refresh when anything moved.
  useSWR(filterDay ? ['jobs-sync-day', filterDay] : null, () => syncJobDay(filterDay), {
    refreshInterval: 30_000, revalidateOnFocus: true, shouldRetryOnError: false,
    onSuccess: (r) => { if (r.added || r.changed) void mutate(MOVED); },
  });
  const scopeDay = dayParam || (reviewLike && reviewDay) || ''; // a table step always has `?day=` (see the redirect below)
  const { data: info } = useSWR(reviewDay && !listMode ? ['job-scraper-day', reviewDay] as const : null, () => getScrapeDay(reviewDay!));
  const { data: settings, error: settingsError, mutate: retrySettings, isValidating: settingsLoading } = useSWR(['jobs-settings'], getJobsSettings);
  const { data: accounts } = useSWR(['jobs-profiles'], () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(['jobs-resume-models'], () => listJobAppliesResumeModels());
  // This visit's pick for every tailor action on the page; not stored, so a reload starts on the default.
  const [pickedModel, setPickedModel] = useState('');

  // Pills: Review = to review on the day. On Review (no Profile filter there) steps 2-5 are
  // the days list's live counts for the day (all profiles; refreshed after an approve). On a table step they are the
  // latest table response for its filters; while a new scope loads the last counts stay (no blank pills).
  const scope = `${filterDay}|${profile}`;
  // A new step or day is a new table; a Profile change keeps it, so its rows stay (dimmed) while the next ones load.
  const tableKey = `${step}|${filterDay}`;
  const [table, setTable] = useState<{ scope: string; counts: Record<JobsStep, number> } | null>(null);
  const onCounts = useCallback((counts: Record<JobsStep, number>) => {
    setTable({ scope, counts });
    // All profiles: the table's answer is the day's freshest count; the days list (loaded once, e.g. before a Tailor
    // all finished) takes it, so the pills on To review and Approved don't go back to an older number.
    if (!profile && filterDay) {
      const fresh = { ready: counts.ready, tailored: counts.tailored, ready_to_apply: counts.ready_to_apply, applied: counts.applied };
      void mutate(['jobs-days'], (ds?: JobDay[]) => ds?.map((d) => (d.day === filterDay ? { ...d, mine: { ...d.mine, ...fresh } } : d)), { revalidate: false });
    }
  }, [scope, profile, filterDay, mutate]);
  const mine = days?.filter((d) => d.day === scopeDay).reduce((m, d) => ({
    ready: m.ready + d.mine.ready, tailored: m.tailored + d.mine.tailored, ready_to_apply: m.ready_to_apply + (d.mine.ready_to_apply ?? 0), applied: m.applied + d.mine.applied,
  }), { ready: 0, tailored: 0, ready_to_apply: 0, applied: 0 });
  const onTable = !reviewLike;
  const stepCounts = !onTable ? mine ?? table?.counts : table?.scope === scope ? table.counts : table?.counts ?? mine;
  // On To review its pill follows the list (DayReview reports it). Every other step counts the day's jobs to review
  // under the team's filters (polled, like the list), so the number doesn't jump between steps; the day's total only
  // until that answers, or when it fails.
  const [reviewCount, setReviewCount] = useState<{ day: string | null; n: number } | null>(null);
  const onReviewCount = useCallback((n: number | undefined) => setReviewCount(n === undefined ? null : { day: reviewDay, n }), [reviewDay]);
  const filteredReview = step === 'review' && reviewCount?.day === reviewDay ? reviewCount.n : undefined;
  const team = useTeamFilters();
  const me = useAuth().user;
  // The day's hand-out under the team filters (the same request and cache as To review's): while you have links left,
  // To review lists yours, so this count is yours too.
  const handoutParams = useMemo(() => {
    const { q: _q, review: _r, source: _s, sort: _so, page: _p, limit: _l, ...rest } = dayJobsParams({ ...DAY_URL_DEFAULTS, ...team.values });
    return rest;
  }, [team.values]);
  const { data: handout } = useSWR(step !== 'review' && reviewDay && !listMode && team.settled
    ? ['review-plan', reviewDay, JSON.stringify(handoutParams)] as const : null,
  () => getReviewPlan(reviewDay!, handoutParams), { refreshInterval: 30_000, revalidateOnFocus: true, keepPreviousData: true, shouldRetryOnError: false });
  const mineLeft = (me?.id && handout?.plan?.people.find((p) => p.id === me.id)?.left) || 0;
  const teamCountParams = useMemo(() => ({
    ...dayJobsParams({ ...DAY_URL_DEFAULTS, ...team.values, review: 'new' }), page: '1', limit: '1', ...(mineLeft > 0 && { assignee: 'me' }),
  }), [team.values, mineLeft]);
  const { data: teamList } = useSWR(step !== 'review' && reviewDay && !listMode && team.settled
    ? ['jobs-review-pill', reviewDay, JSON.stringify(teamCountParams)] as const : null,
  () => listDayJobs(reviewDay!, teamCountParams).then((r) => ({ day: reviewDay, n: r.reviewCounts?.new })),
  { refreshInterval: 30_000, revalidateOnFocus: true, keepPreviousData: true, shouldRetryOnError: false });
  // another day's count (kept while this one loads) is never shown for this day
  const teamReview = step !== 'review' && teamList?.day === reviewDay ? teamList.n : undefined;
  // Approved: the list's total while it's open, else the day's count of approvals waiting for the check
  const [approvedCount, setApprovedCount] = useState<{ day: string | null; n: number } | null>(null);
  const onApprovedCount = useCallback((n: number) => setApprovedCount({ day: reviewDay, n }), [reviewDay]);
  const listApproved = step === 'approved' && approvedCount?.day === reviewDay ? approvedCount.n : undefined;
  const counts = {
    review: filteredReview ?? teamReview ?? info?.toReview, approved: listApproved ?? info?.proposed, ready: stepCounts?.ready, prepare: stepCounts?.tailored, 'ready-to-apply': stepCounts?.ready_to_apply, applied: stepCounts?.applied,
  };

  const go = (next: Record<string, string>, then?: () => void) => discard.guard(() => { setParams(next); then?.(); });
  const dayMode = !listMode && !pending;
  // A new step reads the days list again (its counts feed the review steps' pills; work may have moved since).
  const goStep = (s: Step) => go({ step: s, day: scopeDay }, () => void mutate(['jobs-days']));
  async function approved() {
    try {
      if (reviewDay) await syncJobDay(reviewDay);
    } catch (e) {
      notify.error(e);
    }
    void mutate(MOVED);
  }

  if (params.get('tab') !== null || raw === 'all-jobs') return <Navigate to="/jobs" replace />; // the old Days / All jobs tabs: the days list
  if (rawStep && rawStep !== 'review' && rawStep !== 'approved' && !dayParam) return <Navigate to="/jobs" replace />;
  if (raw && LEGACY_STEP[raw]) { // old step names
    const next = new URLSearchParams(params);
    next.set('step', LEGACY_STEP[raw]);
    return <Navigate to={`/jobs?${next}`} replace />;
  }

  // The day page's header: a back button to the days list and the day.
  const dayLabel = scopeDay ? formatDate(scopeDay) : '';
  const dayHeading = (
    <>
      <Link to="/jobs" className="shell-icon-btn h-9 w-9 flex-shrink-0" aria-label="Back to all days" onClick={discard.link(() => setParams({}))}>
        <ArrowLeft className="h-5 w-5" aria-hidden />
      </Link>
      <h1 className="page-title truncate">{scopeDay ? <time dateTime={scopeDay}>{dayLabel}</time> : 'Job pipeline'}</h1>
    </>
  );
  // One labelled button at the row's end (its menu opens under it, never over the sidebar).
  const addJobs = <ActionMenu label="Add jobs" className={`${SKIP_SM} gap-1 font-medium`} items={[
    { label: 'From team manual sheet', hint: "Team sheet's new rows, on To review", onSelect: () => setAddingManual(true) },
    { label: 'From another sheet…', hint: 'New rows on To review, to approve', onSelect: () => setImporting(true) },
  ]}><Plus size={14} aria-hidden />Add jobs<ChevronDown size={14} aria-hidden /></ActionMenu>;
  // After an add from a sheet: the day's list, its Source counts and info, then the approved jobs' sync (the new jobs wait
  // on To review, except a duplicate of an approved job, which arrives approved).
  const manualAdded = (day: string) => {
    void mutate((k) => Array.isArray(k) && String(k[0]).startsWith('job-scraper-day') && k[1] === day);
    void mutate('job-scraper-days');
    void approved();
  };
  const showManual = (day: string) => discard.guard(() => setParams((p) => {
    const next = new URLSearchParams(p);
    for (const k of ['site', 'page']) next.delete(k);
    next.set('step', 'review');
    next.set('day', day);
    next.set('source', 'manual');
    next.delete('review'); // the added jobs are on To review, the default Show pick
    return next;
  }));
  const profileName = (a: string) => String(accounts?.accounts.find((x) => x._id === a)?.name ?? a);
  // Steps 2-5 filter: Profile (the day is the page scope). It asks first when the panel has unsaved work.
  const filters = (
    <>
      <Dropdown single label="Profile" value={profile ? profileName(profile) : 'All'}>
        {[{ id: '', name: 'All profiles' }, ...(settings?.accountIds ?? []).map((a) => ({ id: a, name: profileName(a) }))].map((o) => (
          <label key={o.id} className={ROW}>
            <input type="radio" name={`${id}-profile`} value={o.id} checked={profile === o.id} onChange={() => discard.guard(() => setProfile(o.id))} />{o.name}
          </label>
        ))}
      </Dropdown>
    </>
  );
  const clearFilters = () => discard.guard(() => { setProfile(''); setParams({ step, day: filterDay }); });
  // Every step but To review shows the team's filters, locked: they are what the To review count is counted under.
  const teamRow = step !== 'review' && team.values && (
    <div role="group" aria-label="Team filters" className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Lock className="h-3 w-3" aria-hidden />Team filters, set on To review: the To review count follows them
      </p>
      <DayFilters teamOnly values={{ ...DAY_URL_DEFAULTS, ...team.values }} patch={NOOP} locked={TEAM_LOCKED}
        badSites={<><BadSitesFilter locked={TEAM_LOCKED} onChanged={NOOP} /><BadCompaniesFilter locked={TEAM_LOCKED} onChanged={NOOP} /></>} />
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader title={dayMode && scopeDay ? `Job pipeline · ${dayLabel}` : 'Job pipeline'} heading={dayMode ? dayHeading : undefined} action={<>
        <Button variant="outline" icon={<Settings className="h-4 w-4" aria-hidden />} onClick={() => setScraper(true)}>Scraper</Button>
      </>} />
      <SidePanel open={scraper} wide title="Scraper" onClose={() => setScraper(false)}>{scraper && <ScraperControls sites={[]} />}</SidePanel>
      {addingManual && reviewDay && <ManualImportDialog day={reviewDay} onClose={() => setAddingManual(false)} onAdded={() => manualAdded(reviewDay)}
        onShowManual={() => showManual(reviewDay)} onOpenScraper={() => setScraper(true)} />}
      {importing && reviewDay && <ImportSheetDialog day={reviewDay} onClose={() => setImporting(false)} onImported={() => manualAdded(reviewDay)} />}
      {syncError && (
        <div role="alert" className="alert-error flex flex-wrap items-center justify-between gap-2 py-2.5">
          <span>Couldn't bring in newly approved jobs: {friendlyMessage(syncError, 'check your connection and try again.')}</span>
          <Button variant="outline" size="sm" busy={syncing} busyLabel="Retrying…" onClick={() => void retrySync()}>Retry</Button>
        </div>
      )}
      {!listMode && !onTable && profile && <p className="text-sm text-muted">Step counts: all profiles</p>}
      {listMode ? <DaysOverview onOpen={(day) => setParams({ day })} /> : pending ? <LoadingState label="Loading the day…" /> : (
      <div className="space-y-4">
      <StepTabs value={step} counts={counts} onChange={goStep}>
        <div className="space-y-4">
        {teamRow}
        {step === 'review' ? (
          reviewDay ? (
            <DayReview day={reviewDay} discard={discard} onApproved={() => void approved()} onReviewCount={onReviewCount} exporting={exporting} onExportClose={() => setExporting(false)}
              actions={<>{addJobs}<ActionMenu label="More actions" className={SKIP_SM} items={[{ label: 'Export filtered…', onSelect: () => setExporting(true) }]} /></>} />
          ) : <LoadingState label="Loading the day…" />
        ) : step === 'approved' ? (
          reviewDay ? (
            // reviewers' approvals waiting for a lead's check; moving them on syncs To tailor like an approve
            <ApprovedList day={reviewDay} onChanged={() => { void mutate(['job-scraper-day', reviewDay]); void approved(); }} onCount={onApprovedCount} />
          ) : <LoadingState label="Loading the day…" />
        ) : (
          <div className="space-y-4">
            {/* The settings line has its height before it loads, so the table under it doesn't jump. */}
            {step === 'ready' && (settings ? (
              <SettingsBar settings={settings} profileCount={accounts?.accounts.length ?? 0} onChange={() => setDrawer(true)} />
            ) : settingsError ? (
              <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
                Couldn't load your settings (profiles, minimum match).
                <Button variant="outline" size="sm" busy={settingsLoading} busyLabel="Retrying…" onClick={() => void retrySettings()}>Retry</Button>
              </p>
            ) : <SkeletonText lines={1} className="h-8 max-w-xl py-2" />)}
            <StepTable key={tableKey} day={filterDay} step={API_STEP[step]} minMatch={settings?.minMatch ?? 80} profile={profile} leading={filters}
              discard={discard} filtered={!!profile} onClearFilters={clearFilters}
              resumeModel={{ options: models?.models ?? [], value: pickedModel || (models?.defaultId ?? ''), onChange: setPickedModel }}
              onChanged={() => void mutate((k) => Array.isArray(k) && k[0] === 'jobs-days')} onCounts={onCounts} />
          </div>
        )}
        </div>
      </StepTabs>
      </div>
      )}
      {discard.dialog}
      <SettingsDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
