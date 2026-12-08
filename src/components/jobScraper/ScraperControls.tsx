import { useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import { useAuth } from '../../auth/useAuth';
import SheetSettingsModal from './SheetSettingsModal';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import ScheduleCard from './ScheduleCard';
import ScraperCard, { OnlineStatus } from './ScraperCard';

/** Run now, schedule and scraper status: cards above the Job scraper tabs, or (`panel`) the Jobs page side panel. */
export default function ScraperControls({ sites, layout = 'cards' }: { sites: string[]; layout?: 'cards' | 'panel' }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  const { data: summary } = useSWR(layout === 'panel' ? ['job-scraper-summary', 30] as const : null, () => api.getScraperSummary(30));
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
  if (layout === 'panel') {
    const links = <>
      Size fill: {data.sizeFillRunning ? 'running' : 'idle'}
      {isAdmin && <> · <button type="button" className="link" disabled={!settings} onClick={() => setSheetOpen(true)}>Sheet settings</button></>}
      {' · '}<Link to="/job-scraper" className="link">All jobs &amp; Sites <span aria-hidden="true">↗</span></Link>
    </>;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <OnlineStatus status={data} short /> · <ScheduleCard inline status={data} sites={runnable} onSaved={() => void mutate()} />
        </div>
        <ScraperCard status={data} sites={runnable} onChanged={() => void mutate()} panel={{ counts: summary?.sites ?? [], links }} />
        {sheetModal}
      </div>
    );
  }
  return (
    <div className="mb-6 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <ScraperCard status={data} sites={runnable} onChanged={() => void mutate()} />
        <ScheduleCard status={data} sites={runnable} onSaved={() => void mutate()} />
      </div>
      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={!settings} onClick={() => setSheetOpen(true)}>Sheet settings</button>
        </div>
      )}
      {sheetModal}
    </div>
  );
}
