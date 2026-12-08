import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { type JobRowsResult, type JobsStep, getJobsSettings, getScrapeDay, listAccounts, listJobDays, listJobRows, listJobAppliesResumeModels, syncJobDay } from '../api/endpoints';
import ActionMenu from '../components/ActionMenu';
import ImportSheetDialog from '../components/jobs/ImportSheetDialog';
import OlderResumesDialog from '../components/jobs/OlderResumesDialog';
import { useAuth } from '../auth/useAuth';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import DayReview from '../components/jobScraper/DayReview';
import { useDiscardGuard } from '../components/jobScraper/useDiscardGuard';
import ScraperControls from '../components/jobScraper/ScraperControls';
import SidePanel from '../components/SidePanel';
import SettingsBar from '../components/jobs/SettingsBar';
import SettingsDrawer from '../components/jobs/SettingsDrawer';
import StepTable from '../components/jobs/StepTable';
import StepTabs, { STEPS, type Step } from '../components/jobs/StepTabs';
import { messageOf, notify } from '../lib/notify';
import { dayLabel, scoringPoll } from '../lib/jobsDay';

const NO_REVALIDATE = { revalidateOnFocus: false, revalidateOnReconnect: false } as const;
const PICK_A_DAY = 'Pick a day to review';

/**
 * `/jobs/days/:day`: settings summary plus the four steps; Review is the scraper's day review. `/jobs/days/all` is
 * the All days scope: steps 2-4 across every day still kept (30 days), with a Day column; Review stays per day.
 */
export default function JobsDay() {
  const { day = '' } = useParams();
  const all = day === 'all';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const [importing, setImporting] = useState(false);
  const [older, setOlder] = useState(false);
  const [scraper, setScraper] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [profile, setProfile] = useState('');
  const admin = useAuth().user?.role === 'admin';
  const discard = useDiscardGuard(); // Review's open job may have unsaved edits

  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  // Opening the day appends this user's rows; the SWR key also keeps a StrictMode double mount to one call.
  const { data: sync, error: syncError, mutate: resync } = useSWR(all ? null : ['jobs-sync', day], () => syncJobDay(day), NO_REVALIDATE);
  const filter = { q, profile };
  // A day's counts; All days takes them from its table's own response (allCounts).
  const { data: rows, error: rowsError, mutate: refreshRows } = useSWR<JobRowsResult>(
    !all && sync ? ['jobs-rows', day, q, profile] : null, () => listJobRows(day, 'ready', sync?.runId ?? undefined, filter),
    { ...NO_REVALIDATE, refreshInterval: (d) => scoringPoll(d?.runStatus) });
  const [allCounts, setAllCounts] = useState<Record<JobsStep, number> | null>(null);
  const { data: info, error: infoError } = useSWR(all ? null : ['job-scraper-day', day] as const, () => getScrapeDay(day));
  // The days list (picker options, All days' Review pill): read from the cache (the Days table fills it); fetched only
  // in All days or when the picker is used.
  const { data: days, mutate: loadDays } = useSWR(['jobs-days'], () => listJobDays(30),
    { ...NO_REVALIDATE, revalidateOnMount: false, revalidateIfStale: false });
  useEffect(() => { if (all) void loadDays(); }, [all, loadDays]);
  const { data: settings } = useSWR(['jobs-settings'], getJobsSettings);
  const { data: accounts } = useSWR(['jobs-profiles'], () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(['jobs-resume-models'], () => listJobAppliesResumeModels());

  const modelId = settings && (settings.resumeModel ?? settings.defaults.resumeModel);
  const toReview = all ? (days ?? []).reduce((n, d) => n + d.toReview, 0) : info?.toReview ?? 0;
  const stepCounts = all ? allCounts : rows?.counts;
  const counts: Record<Step, number> = { review: toReview, ready: stepCounts?.ready ?? 0, tailored: stepCounts?.tailored ?? 0, applied: stepCounts?.applied ?? 0 };
  // The default step is picked once per day, when the counts are in (or sync failed), and then stays put: approving
  // the last job must not pull the reviewer off Review. All days has no Review (?step=review falls back) and starts on
  // Needs tailoring: its counts come with the table.
  const asked = STEPS.find((s) => s === params.get('step') && !(all && s === 'review'));
  const [picked, setPicked] = useState<{ day: string; step: Step } | null>(null);
  const ready = all || ((!!info || !!infoError) && (!!rows || !!syncError || !!rowsError));
  if (!asked && ready && picked?.day !== day) setPicked({ day, step: all ? 'ready' : STEPS.slice(0, 3).find((s) => counts[s] > 0) ?? 'review' });
  const step = asked ?? (picked?.day === day ? picked.step : null);
  const runId = all ? undefined : sync?.runId;

  async function approved() {
    try {
      const fresh = await resync();
      await refreshRows(listJobRows(day, 'ready', fresh?.runId ?? undefined, filter), { revalidate: false });
    } catch (e) {
      notify.error(e);
    }
  }

  const go = (to: string) => discard.guard(() => navigate(to));
  const dayOptions = days?.map((d) => d.day) ?? [];
  if (!all && day && !dayOptions.includes(day)) dayOptions.unshift(day); // a day older than the list
  const profileName = (id: string) => String(accounts?.accounts.find((a) => a._id === id)?.name ?? id);

  return (
    <div className="space-y-4">
      <Link to="/jobs" className="link text-sm">← Days list</Link>
      <PageHeader title={all ? 'Jobs · All days' : `Jobs · ${dayLabel(day)}`} action={<>
        {admin && <button type="button" className="btn btn-outline" onClick={() => setScraper(true)}>Scraper ⚙</button>}
        <ActionMenu label="More" className="btn btn-outline" items={[
          ...(all ? [] : [{ label: 'Import jobs from sheet…', onSelect: () => setImporting(true) }]),
          { label: 'Older resumes (before Jobs page)', onSelect: () => setOlder(true) },
        ]}>⋯ More</ActionMenu>
      </>} />
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <label htmlFor="jobs-day">Day</label>
        <select id="jobs-day" className="input w-auto py-1.5" value={day} onFocus={() => { if (!days) void loadDays(); }} onChange={(e) => go(`/jobs/days/${e.target.value}`)}>
          <option value="all">All days (last 30)</option>
          {dayOptions.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
        {all && <span>Showing every day from the last 30 days</span>}
      </div>
      {admin && <SidePanel open={scraper} wide title="Scraper" onClose={() => setScraper(false)}>{scraper && <ScraperControls sites={[]} />}</SidePanel>}
      {importing && <ImportSheetDialog day={day} onClose={() => setImporting(false)} onImported={() => void approved()} />}
      {older && <OlderResumesDialog onClose={() => setOlder(false)} />}
      {syncError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't sync this day: {messageOf(syncError, 'unknown error')}</p>}
      {(infoError || rowsError) && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load this day: {messageOf(infoError ?? rowsError, 'unknown error')}</p>}
      {step === null ? <LoadingSpinner className="p-6" text="Loading..." /> : (
      <StepTabs value={step} counts={counts} disabled={all ? { review: PICK_A_DAY } : {}}
        onChange={(s) => discard.guard(() => setParams((p) => { const next = new URLSearchParams(p); next.set('step', s); return next; }, { replace: true }))}>
        {step === 'review' ? (
          <DayReview day={day} discard={discard} onApproved={() => void approved()} exporting={exporting} onExportClose={() => setExporting(false)}
            actions={<ActionMenu label="More actions" className="btn text-sm" items={[{ label: 'Export filtered…', onSelect: () => setExporting(true) }]} />} />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <input type="search" className="input w-56 py-1.5 text-sm" placeholder="Search job or company" aria-label="Search job or company"
                value={search} onChange={(e) => setSearch(e.target.value)} />
              <select className="input w-auto py-1.5 text-sm" aria-label="Profile" value={profile} onChange={(e) => setProfile(e.target.value)}>
                <option value="">All profiles</option>
                {(settings?.accountIds ?? []).map((id) => <option key={id} value={id}>{profileName(id)}</option>)}
              </select>
              {settings && (
                <SettingsBar settings={settings} profileCount={accounts?.accounts.length ?? 0}
                  modelLabel={models?.models.find((m) => m.id === modelId)?.label ?? modelId} onChange={() => setDrawer(true)} />
              )}
            </div>
            {all || runId
            ? <StepTable key={`${day}|${step}|${q}|${profile}`} day={day} runId={runId ?? undefined} step={step} minMatch={rows?.minMatch ?? settings?.minMatch ?? 80}
                q={q} profile={profile} dayLink={(d) => discard.link(() => navigate(`/jobs/days/${d}`))}
                modelCostUsd={models?.models.find((m) => m.id === modelId)?.estCostUsd ?? null} onChanged={() => void refreshRows()} onCounts={all ? setAllCounts : undefined} />
            : <p className="text-sm text-muted">{syncError ? "Couldn't load this day's jobs." : 'No jobs to show: this day is past retention.'}</p>}
          </div>
        )}
      </StepTabs>
      )}
      {discard.dialog}
      <SettingsDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
