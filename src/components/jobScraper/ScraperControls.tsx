import { useState } from 'react';
import useSWR from 'swr';
import { useAuth } from '../../auth/useAuth';
import SheetSettingsModal from './SheetSettingsModal';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import { relativeTime } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import ScheduleCard, { nextRun } from './ScheduleCard';
import ScraperCard, { OnlineStatus } from './ScraperCard';

/** Schedule, scraper status and (admins) run now: the Jobs page Scraper side panel. The schedule is a team setting. */
export default function ScraperControls({ sites }: { sites: string[] }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  const { data: summary } = useSWR(['job-scraper-summary', 30] as const, () => api.getScraperSummary(30));
  const me = useAuth().user;
  const isAdmin = me?.role === 'admin';
  // Run now with site picks, Cancel run: admins, interview managers, and people an admin gave the right
  const canRun = isAdmin || me?.role === 'interview_manager' || !!me?.canRunScraper;
  const { data: settings, mutate: refreshSettings } = useSWR('job-scraper-settings', api.getScraperSettings);
  const [sheetOpen, setSheetOpen] = useState(false);

  if (!data) {
    return error
      ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load scraper status: {error instanceof Error ? error.message : String(error)}</p>
      : <LoadingSpinner className="p-6" text="Loading..." />;
  }
  // The scraper reports the sites it can run; before its first check-in, fall back to sites that have jobs.
  const runnable = data.sites?.length ? [...data.sites].sort() : sites;
  const sheetModal = sheetOpen && settings && (
    <SheetSettingsModal sheet={settings.sheet} serviceAccount={settings.serviceAccount} onClose={() => setSheetOpen(false)}
      onSaved={() => { setSheetOpen(false); void refreshSettings(); }} />
  );
  const links = isAdmin && <button type="button" className="link" disabled={!settings} onClick={() => setSheetOpen(true)}>Sheet settings</button>;
  // The schedule is the team's: a save applies to everyone from the next scrape and never starts a run.
  async function saved() {
    const fresh = await mutate();
    const when = fresh && nextRun(fresh);
    notify.success(`Saved for the whole team. Applies from the next scrape${when ? ` (${when})` : ''}.`);
  }
  const next = nextRun(data);
  const by = data.schedule.updatedBy, at = data.schedule.savedAt;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
        Team setting — changes apply to everyone, starting with the next scheduled scrape{next ? ` (${next})` : ''}.
        {by && at && <p className="mt-0.5 text-xs text-muted" title={parseUtc(at).toLocaleString()}>Last changed by {by.name}, {relativeTime(parseUtc(at).toISOString(), Date.now())}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <OnlineStatus status={data} /> · <ScheduleCard status={data} sites={runnable} onSaved={() => void saved()} />
        <span className="text-xs text-muted">· Size fill: {data.sizeFillRunning ? 'running' : 'idle'}</span>
      </div>
      <ScraperCard status={data} sites={runnable} onChanged={() => void mutate()} counts={summary?.sites ?? []} links={links} canRun={canRun} />
      {sheetModal}
    </div>
  );
}
