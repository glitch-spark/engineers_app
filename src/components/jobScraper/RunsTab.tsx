import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import Pagination from '../Pagination';
import RunDetail from './RunDetail';
import { RunsTable } from './RunsTable';
import ScheduleCard from './ScheduleCard';
import ScraperCard from './ScraperCard';

export default function RunsTab({ sites }: { sites: string[] }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [selected, setSelected] = useState<string | null>(null);
  const active = !!data?.activeRun;
  const runs = useSWR(['job-scraper-runs', page, limit] as const, () => api.listScrapeRuns(page, limit), {
    keepPreviousData: true,
    refreshInterval: active ? 5000 : 0,
  });
  if (!data) {
    return error
      ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load scraper status: {error instanceof Error ? error.message : String(error)}</p>
      : <LoadingSpinner className="p-6" text="Loading..." />;
  }
  // The scraper reports the sites it can run; before its first check-in, fall back to sites that have jobs.
  const runnable = data.sites?.length ? [...data.sites].sort() : sites;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <ScraperCard status={data} sites={runnable} onChanged={() => { void mutate(); void runs.mutate(); }} />
        <ScheduleCard status={data} sites={runnable} onSaved={() => void mutate()} />
      </div>
      <RunsTable runs={runs.data?.runs ?? []} loading={runs.isLoading} onSelect={setSelected}
        error={runs.error ? (runs.error instanceof Error ? runs.error.message : 'Unknown error') : undefined} />
      <Pagination info={runs.data?.pagination} onPage={setPage} pageSize={limit}
        onPageSize={(n) => { setLimit(n); setPage(1); }} label="Runs pagination" />
      {selected && <RunDetail runId={selected} onClose={() => setSelected(null)} onChanged={() => { void mutate(); void runs.mutate(); }} />}
    </div>
  );
}
