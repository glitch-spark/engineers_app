import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { getJobsSettings, getScrapeDay, listAccounts, listJobRows, listJobAppliesResumeModels, syncJobDay } from '../api/endpoints';
import ActionMenu from '../components/ActionMenu';
import ImportSheetDialog from '../components/jobs/ImportSheetDialog';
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

/** `/jobs/days/:day`: settings summary plus the four steps; Review is the scraper's day review. */
export default function JobsDay() {
  const { day = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const [importing, setImporting] = useState(false);
  const [scraper, setScraper] = useState(false);
  const [exporting, setExporting] = useState(false);
  const admin = useAuth().user?.role === 'admin';
  const discard = useDiscardGuard(); // Review's open job may have unsaved edits

  // Opening the day appends this user's rows; the SWR key also keeps a StrictMode double mount to one call.
  const { data: sync, error: syncError, mutate: resync } = useSWR(['jobs-sync', day], () => syncJobDay(day), NO_REVALIDATE);
  const { data: rows, error: rowsError, mutate: refreshRows } = useSWR(sync ? ['jobs-rows', day] : null, () => listJobRows(day, 'ready', sync?.runId ?? undefined),
    { ...NO_REVALIDATE, refreshInterval: (d) => scoringPoll(d?.runStatus) });
  const { data: info, error: infoError } = useSWR(['job-scraper-day', day] as const, () => getScrapeDay(day));
  const { data: settings } = useSWR(['jobs-settings'], getJobsSettings);
  const { data: accounts } = useSWR(['jobs-profiles'], () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(['jobs-resume-models'], () => listJobAppliesResumeModels());

  const modelId = settings && (settings.resumeModel ?? settings.defaults.resumeModel);
  const counts: Record<Step, number> = { review: info?.toReview ?? 0, ready: rows?.counts.ready ?? 0, tailored: rows?.counts.tailored ?? 0, applied: rows?.counts.applied ?? 0 };
  // The default step is picked once per day, when the counts are in (or sync failed), and then stays put: approving
  // the last job must not pull the reviewer off Review.
  const asked = STEPS.find((s) => s === params.get('step'));
  const [picked, setPicked] = useState<{ day: string; step: Step } | null>(null);
  const ready = (!!info || !!infoError) && (!!rows || !!syncError || !!rowsError);
  if (!asked && ready && picked?.day !== day) setPicked({ day, step: STEPS.slice(0, 3).find((s) => counts[s] > 0) ?? 'review' });
  const step = asked ?? (picked?.day === day ? picked.step : null);

  async function approved() {
    try {
      const fresh = await resync();
      await refreshRows(listJobRows(day, 'ready', fresh?.runId ?? undefined), { revalidate: false });
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <div className="space-y-4">
      <Link to="/jobs" className="link text-sm">← All days</Link>
      <PageHeader title={`Jobs · ${dayLabel(day)}`} action={<>
        <Link to="/resume/generated" className="btn btn-outline">Resume history</Link>
        {admin && <button type="button" className="btn btn-outline" onClick={() => setScraper(true)}>Scraper ⚙</button>}
        <ActionMenu label="More" className="btn btn-outline" items={[{ label: 'Import jobs from sheet…', onSelect: () => setImporting(true) }]}>⋯ More</ActionMenu>
      </>} />
      {admin && <SidePanel open={scraper} wide title="Scraper" onClose={() => setScraper(false)}>{scraper && <ScraperControls sites={[]} />}</SidePanel>}
      {importing && <ImportSheetDialog day={day} onClose={() => setImporting(false)} onImported={() => void approved()} />}
      {syncError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't sync this day: {messageOf(syncError, 'unknown error')}</p>}
      {(infoError || rowsError) && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load this day: {messageOf(infoError ?? rowsError, 'unknown error')}</p>}
      {step === null ? <LoadingSpinner className="p-6" text="Loading..." /> : (
      <StepTabs value={step} counts={counts} onChange={(s) => discard.guard(() => setParams((p) => { const next = new URLSearchParams(p); next.set('step', s); return next; }, { replace: true }))}>
        {step === 'review' ? (
          <DayReview day={day} discard={discard} onApproved={() => void approved()} exporting={exporting} onExportClose={() => setExporting(false)}
            actions={<ActionMenu label="More actions" className="btn text-sm" items={[{ label: 'Export filtered…', onSelect: () => setExporting(true) }]} />} />
        ) : (
          <div className="space-y-4">
            {settings && (
              <SettingsBar settings={settings} profileCount={accounts?.accounts.length ?? 0}
                modelLabel={models?.models.find((m) => m.id === modelId)?.label ?? modelId} onChange={() => setDrawer(true)} />
            )}
            {sync?.runId
            ? <StepTable key={step} day={day} runId={sync.runId} step={step} minMatch={rows?.minMatch ?? settings?.minMatch ?? 80}
                modelCostUsd={models?.models.find((m) => m.id === modelId)?.estCostUsd ?? null} onChanged={() => void refreshRows()} />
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
