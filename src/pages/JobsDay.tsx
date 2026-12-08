import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { getJobsSettings, getScrapeDay, listAccounts, listJobRows, listResumeModels, syncJobDay } from '../api/endpoints';
import LoadingSpinner from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import DayReview from '../components/jobScraper/DayReview';
import SettingsBar from '../components/jobs/SettingsBar';
import SettingsDrawer from '../components/jobs/SettingsDrawer';
import StepTabs, { STEPS, type Step } from '../components/jobs/StepTabs';
import { notify } from '../lib/notify';
import { dayLabel } from '../lib/jobsDay';

const EMPTY: Record<Exclude<Step, 'review'>, string> = {
  ready: 'Nothing needs tailoring right now.',
  tailored: 'No resumes ready yet.',
  applied: 'Nothing applied yet. Jobs show up here once Bid Track records an application.',
};
const NO_REVALIDATE = { revalidateOnFocus: false, revalidateOnReconnect: false } as const;

/** `/jobs/days/:day`: settings summary plus the four steps; Review is the scraper's day review. */
export default function JobsDay() {
  const { day = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);

  // Opening the day appends this user's rows; the SWR key also keeps a StrictMode double mount to one call.
  const { data: sync, error: syncError, mutate: resync } = useSWR(['jobs-sync', day], () => syncJobDay(day), NO_REVALIDATE);
  const { data: rows, mutate: refreshRows } = useSWR(sync ? ['jobs-rows', day] : null, () => listJobRows(day, 'ready', sync?.runId ?? undefined), NO_REVALIDATE);
  const { data: info } = useSWR(['job-scraper-day', day] as const, () => getScrapeDay(day));
  const { data: settings } = useSWR(['jobs-settings'], getJobsSettings);
  const { data: accounts } = useSWR(['jobs-profiles'], () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(['jobs-resume-models'], () => listResumeModels('resume'));

  const modelId = settings && (settings.resumeModel ?? settings.defaults.resumeModel);
  const counts: Record<Step, number> = { review: info?.toReview ?? 0, ready: rows?.counts.ready ?? 0, tailored: rows?.counts.tailored ?? 0, applied: rows?.counts.applied ?? 0 };
  // The default step is picked once per day, when the counts are in (or sync failed), and then stays put: approving
  // the last job must not pull the reviewer off Review.
  const asked = STEPS.find((s) => s === params.get('step'));
  const [picked, setPicked] = useState<{ day: string; step: Step } | null>(null);
  const ready = !!info && (!!rows || !!syncError);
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
      <PageHeader title={`Jobs · ${dayLabel(day)}`} />
      {settings && (
        <SettingsBar settings={settings} profileCount={accounts?.accounts.length ?? 0}
          modelLabel={models?.models.find((m) => m.id === modelId)?.label ?? modelId} onChange={() => setDrawer(true)} />
      )}
      {syncError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't sync this day: {syncError instanceof Error ? syncError.message : String(syncError)}</p>}
      {step === null ? <LoadingSpinner className="p-6" text="Loading..." /> : (
      <StepTabs value={step} counts={counts} onChange={(s) => setParams((p) => { const next = new URLSearchParams(p); next.set('step', s); return next; }, { replace: true })}>
        {step === 'review' ? <DayReview day={day} onApproved={() => void approved()} /> : (
          <p className="text-sm text-muted">{counts[step] ? `${counts[step]} jobs` : EMPTY[step]}</p>
        )}
      </StepTabs>
      )}
      <SettingsDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
