import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useAuth } from '../../auth/useAuth';
import { notify } from '../../lib/notify';
import SheetSettingsModal from './SheetSettingsModal';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import ScheduleCard from './ScheduleCard';
import ScraperCard from './ScraperCard';

/** Run now, schedule and scraper status: shown above the Job scraper tabs. */
export default function ScraperControls({ sites }: { sites: string[] }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  const isAdmin = useAuth().user?.role === 'admin';
  const { mutate: mutateAll } = useSWRConfig();
  const { data: settings, mutate: refreshSettings } = useSWR('job-scraper-settings', api.getScraperSettings);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const noSheet = !settings?.sheet.sheetUrl;

  async function importManual() {
    setImporting(true);
    try {
      const r = await api.importManualJobs();
      notify.success(`Imported ${r.imported}, ${r.duplicate} already stored, ${r.invalid} invalid; fetching details for ${r.detailsQueued}`);
      void mutateAll((k) => Array.isArray(k) && k[0] === 'job-scraper-jobs');
    } catch (e) {
      notify.error(e);
    } finally {
      setImporting(false);
    }
  }

  if (!data) {
    return error
      ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load scraper status: {error instanceof Error ? error.message : String(error)}</p>
      : <LoadingSpinner className="p-6" text="Loading..." />;
  }
  // The scraper reports the sites it can run; before its first check-in, fall back to sites that have jobs.
  const runnable = data.sites?.length ? [...data.sites].sort() : sites;
  return (
    <div className="mb-6 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <ScraperCard status={data} sites={runnable} onChanged={() => void mutate()} />
        <ScheduleCard status={data} sites={runnable} onSaved={() => void mutate()} />
      </div>
      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={noSheet || importing} title={noSheet ? 'Save the sheet link first' : undefined} onClick={importManual}>Import from Manual(Raw)</button>
          <button type="button" className="btn" disabled={!settings} onClick={() => setSheetOpen(true)}>Sheet settings</button>
        </div>
      )}
      {sheetOpen && settings && (
        <SheetSettingsModal sheet={settings.sheet} serviceAccount={settings.serviceAccount} onClose={() => setSheetOpen(false)}
          onSaved={() => { setSheetOpen(false); void refreshSettings(); }} />
      )}
    </div>
  );
}
