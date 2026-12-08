import { useCallback, useId, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import {
  type JobDay, type JobsStep, getJobsSettings, getScrapeDay, listAccounts, listJobDays, listJobAppliesResumeModels, syncJobDay, syncJobs,
} from '../api/endpoints';
import { useAuth } from '../auth/useAuth';
import ActionMenu from '../components/ActionMenu';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import SidePanel from '../components/SidePanel';
import AllJobs from '../components/jobScraper/AllJobs';
import DayReview from '../components/jobScraper/DayReview';
import { Dropdown, ROW } from '../components/jobScraper/DayFilters';
import ScraperControls from '../components/jobScraper/ScraperControls';
import { useDiscardGuard } from '../components/jobScraper/useDiscardGuard';
import ImportSheetDialog from '../components/jobs/ImportSheetDialog';
import OlderResumesDialog from '../components/jobs/OlderResumesDialog';
import SettingsBar from '../components/jobs/SettingsBar';
import SettingsDrawer from '../components/jobs/SettingsDrawer';
import StepTable from '../components/jobs/StepTable';
import StepTabs, { API_STEP, STEPS, type Step } from '../components/jobs/StepTabs';
import { SKIP_SM } from '../components/jobScraper/reviewFacts';
import { teamDay } from '../lib/jobScraperFilters';
import { dayLabel } from '../lib/jobsDay';
import { messageOf, notify } from '../lib/notify';

const NO_REVALIDATE = { revalidateOnFocus: false, revalidateOnReconnect: false } as const;
const isStep = (s: string | null): s is Step => STEPS.includes(s as Step);
/** Old step names in links: `tailored` was "Resumes ready", now Prepare. */
const LEGACY_STEP: Record<string, Step> = { tailored: 'prepare' };
/** The Jobs-page keys a sync or an approve can move: the days list (picker hints, pills) and the step tables. */
const MOVED = (k: unknown) => Array.isArray(k) && (k[0] === 'jobs-days' || k[0] === 'jobs-table');
const hint = (d: JobDay) => (d.toReview > 0 ? `${d.toReview.toLocaleString('en-US')} to review` : d.newJobs ? 'reviewed' : 'no jobs');

/** The newest day with jobs to review, else the newest day; null while the days list loads. */
export function defaultReviewDay(days: JobDay[] | undefined, failed: boolean): string | null {
  if (!days) return failed ? teamDay() : null;
  return (days.find((d) => d.toReview > 0) ?? days[0])?.day ?? teamDay();
}

/**
 * `/jobs`: the pipeline. Step tabs Review │ Needs tailoring │ Prepare │ Ready to apply │ Applied │ All jobs (`?step=`). Review is one
 * day (`?day=`, default the newest day with jobs to review); steps 2-5 span every retained day, `?day=` filters them
 * to one. Opening the page syncs the retained days' approved jobs into the caller's runs (no AI).
 */
export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const { mutate } = useSWRConfig();
  const [scraper, setScraper] = useState(false);
  const [older, setOlder] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [profile, setProfile] = useState('');
  const admin = useAuth().user?.role === 'admin';
  const id = useId();
  const discard = useDiscardGuard(); // an open job (Review, All jobs) may have unsaved edits

  const raw = params.get('step');
  const step: Step = isStep(raw) ? raw : LEGACY_STEP[raw ?? ''] ?? 'review';
  const dayParam = params.get('day') ?? '';

  const { data: days, error: daysError } = useSWR(['jobs-days'], () => listJobDays(30), NO_REVALIDATE);
  const { error: syncError } = useSWR(['jobs-sync-all'], syncJobs, {
    ...NO_REVALIDATE, shouldRetryOnError: false, onSuccess: (r) => { if (r.added) void mutate(MOVED); },
  });
  const reviewDay = (step === 'review' && dayParam) || defaultReviewDay(days, !!daysError);
  const filterDay = step === 'review' ? '' : dayParam;
  const { data: info } = useSWR(reviewDay ? ['job-scraper-day', reviewDay] as const : null, () => getScrapeDay(reviewDay!));
  const { data: settings } = useSWR(['jobs-settings'], getJobsSettings);
  const { data: accounts } = useSWR(['jobs-profiles'], () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(['jobs-resume-models'], () => listJobAppliesResumeModels());
  const modelId = settings && (settings.resumeModel ?? settings.defaults.resumeModel);

  // Pills: Review = to review on the picked day. On Review and All jobs (no Day / Profile filter there) steps 2-5 are
  // the days list's live sums (all profiles, all days; refreshed after an approve). On a table step they are the
  // latest table response for its filters; while a new scope loads the last counts stay (no blank pills).
  const scope = `${filterDay}|${profile}`;
  const tableKey = `${step}|${scope}`;
  const [table, setTable] = useState<{ scope: string; counts: Record<JobsStep, number> } | null>(null);
  const onCounts = useCallback((counts: Record<JobsStep, number>) => setTable({ scope, counts }), [scope]);
  const mine = days?.reduce((m, d) => ({
    ready: m.ready + d.mine.ready, tailored: m.tailored + d.mine.tailored, ready_to_apply: m.ready_to_apply + (d.mine.ready_to_apply ?? 0), applied: m.applied + d.mine.applied,
  }), { ready: 0, tailored: 0, ready_to_apply: 0, applied: 0 });
  const onTable = step !== 'review' && step !== 'all-jobs';
  const stepCounts = !onTable ? mine ?? table?.counts : table?.scope === scope ? table.counts : table?.counts ?? mine;
  const counts = {
    review: info?.toReview, ready: stepCounts?.ready, prepare: stepCounts?.tailored, 'ready-to-apply': stepCounts?.ready_to_apply, applied: stepCounts?.applied,
  };

  const go = (next: Record<string, string>) => discard.guard(() => setParams(next));
  async function approved() {
    try {
      if (reviewDay) await syncJobDay(reviewDay);
    } catch (e) {
      notify.error(e);
    }
    void mutate(MOVED);
  }

  if (params.get('tab') !== null || (raw && LEGACY_STEP[raw])) { // the old Days / All jobs tabs, old step names
    const next = new URLSearchParams(params);
    next.delete('tab');
    if (params.get('tab') === 'all') next.set('step', 'all-jobs');
    if (raw && LEGACY_STEP[raw]) next.set('step', LEGACY_STEP[raw]);
    return <Navigate to={`/jobs?${next}`} replace />;
  }

  const listed = days?.map((d) => d.day) ?? [];
  const reviewOptions = [...(reviewDay && !listed.includes(reviewDay) ? [{ day: reviewDay, label: dayLabel(reviewDay) }] : []),
    ...(days ?? []).map((d) => ({ day: d.day, label: `${dayLabel(d.day)} · ${hint(d)}` }))];
  // The same Dropdown as the steps' Day filter, one day only (Review works a day at a time), with progress hints.
  const dayPicker = (
    <span className="flex items-center gap-1">
      <Dropdown single label="Day" value={reviewDay ? dayLabel(reviewDay) : '…'}>
        {reviewOptions.map((o) => (
          <label key={o.day} className={ROW}>
            <input type="radio" name={`${id}-day`} value={o.day} checked={reviewDay === o.day} onChange={() => go({ step: 'review', day: o.day })} />{o.label}
          </label>
        ))}
      </Dropdown>
      <ActionMenu label="Day actions" className={SKIP_SM} items={[{ label: 'Import jobs from sheet…', onSelect: () => setImporting(true) }]} />
    </span>
  );
  const profileName = (a: string) => String(accounts?.accounts.find((x) => x._id === a)?.name ?? a);
  // Steps 2-5 filters, in the same order as Review's: Day first, then Profile. Both ask first when the panel has unsaved work.
  const filters = (
    <>
      <Dropdown single label="Day" value={filterDay ? dayLabel(filterDay) : 'All'}>
        {['', ...(filterDay && !listed.includes(filterDay) ? [filterDay] : []), ...listed].map((d) => (
          <label key={d || 'all'} className={ROW}>
            <input type="radio" name={`${id}-filter-day`} value={d} checked={filterDay === d} onChange={() => go(d ? { step, day: d } : { step })} />
            {d ? dayLabel(d) : 'All days (last 30)'}
          </label>
        ))}
      </Dropdown>
      <Dropdown single label="Profile" value={profile ? profileName(profile) : 'All'}>
        {[{ id: '', name: 'All profiles' }, ...(settings?.accountIds ?? []).map((a) => ({ id: a, name: profileName(a) }))].map((o) => (
          <label key={o.id} className={ROW}>
            <input type="radio" name={`${id}-profile`} value={o.id} checked={profile === o.id} onChange={() => discard.guard(() => setProfile(o.id))} />{o.name}
          </label>
        ))}
      </Dropdown>
    </>
  );
  const clearFilters = () => discard.guard(() => { setProfile(''); setParams({ step }); });

  return (
    <div className="space-y-4">
      <PageHeader title="Jobs" action={<>
        {admin && <button type="button" className="btn btn-outline" onClick={() => setScraper(true)}>Scraper ⚙</button>}
        <ActionMenu label="More" className="btn btn-outline" items={[{ label: 'Older resumes (before Jobs page)', onSelect: () => setOlder(true) }]}>⋯ More</ActionMenu>
      </>} />
      {admin && <SidePanel open={scraper} wide title="Scraper" onClose={() => setScraper(false)}>{scraper && <ScraperControls sites={[]} onBrowse={() => setScraper(false)} />}</SidePanel>}
      {older && <OlderResumesDialog onClose={() => setOlder(false)} />}
      {importing && reviewDay && <ImportSheetDialog day={reviewDay} onClose={() => setImporting(false)} onImported={() => void approved()} />}
      {syncError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't bring in newly approved jobs: {messageOf(syncError, 'unknown error')}</p>}
      {!onTable && profile && <p className="text-[13px] text-muted">Step counts: all profiles, all days</p>}
      <StepTabs value={step} counts={counts} onChange={(s) => go({ step: s })}>
        {step === 'review' ? (
          reviewDay ? (
            <DayReview day={reviewDay} discard={discard} leading={dayPicker} onApproved={() => void approved()} exporting={exporting} onExportClose={() => setExporting(false)}
              actions={<ActionMenu label="More actions" className={SKIP_SM} items={[{ label: 'Export filtered…', onSelect: () => setExporting(true) }]} />} />
          ) : <LoadingSpinner className="p-6" text="Loading..." />
        ) : step === 'all-jobs' ? <AllJobs discard={discard} /> : (
          <div className="space-y-4">
            {step === 'ready' && settings && (
              <SettingsBar settings={settings} profileCount={accounts?.accounts.length ?? 0}
                modelLabel={models?.models.find((m) => m.id === modelId)?.label ?? modelId} onChange={() => setDrawer(true)} />
            )}
            <StepTable key={tableKey} day={filterDay || 'all'} step={API_STEP[step]} minMatch={settings?.minMatch ?? 80} profile={profile} leading={filters}
              discard={discard} filtered={!!(profile || filterDay)} onClearFilters={clearFilters}
              dayLink={(d) => ({ to: `/jobs?step=${step}&day=${d}`, onClick: discard.link(() => setParams({ step, day: d })) })}
              modelCostUsd={models?.models.find((m) => m.id === modelId)?.estCostUsd ?? null}
              onChanged={() => void mutate((k) => Array.isArray(k) && k[0] === 'jobs-days')} onCounts={onCounts} />
          </div>
        )}
      </StepTabs>
      {discard.dialog}
      <SettingsDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
