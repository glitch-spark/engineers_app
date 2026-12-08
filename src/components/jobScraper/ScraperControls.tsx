import { useState } from 'react';
import useSWR from 'swr';
import { useAuth } from '../../auth/useAuth';
import SheetSettingsModal from './SheetSettingsModal';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import ScheduleCard from './ScheduleCard';
import ScraperCard, { OnlineStatus } from './ScraperCard';

/** Run now, schedule and scraper status: the Jobs page Scraper side panel. `onBrowse`: the All jobs link was followed. */
export default function ScraperControls({ sites, onBrowse }: { sites: string[]; onBrowse?: () => void }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  const { data: summary } = useSWR(['job-scraper-summary', 30] as const, () => api.getScraperSummary(30));
  const isAdmin = useAuth().user?.role === 'admin';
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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <OnlineStatus status={data} /> · <ScheduleCard status={data} sites={runnable} onSaved={() => void mutate()} />
        <span className="text-xs text-muted">· Size fill: {data.sizeFillRunning ? 'running' : 'idle'}</span>
      </div>
      <ScraperCard status={data} sites={runnable} onChanged={() => void mutate()} counts={summary?.sites ?? []} links={links} onBrowse={onBrowse} />
      {sheetModal}
    </div>
  );
}
