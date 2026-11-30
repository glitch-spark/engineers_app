import useSWR from 'swr';
import * as api from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import ScheduleCard from './ScheduleCard';
import ScraperCard from './ScraperCard';

/** Task 8 adds run history and detail below the two cards. */
export default function RunsTab({ sites }: { sites: string[] }) {
  const { data, error, mutate } = useSWR('job-scraper-status', api.getScraperStatus, {
    refreshInterval: (d) => (d?.activeRun ? 5000 : 30000),
  });
  if (!data) {
    return error
      ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load scraper status: {error instanceof Error ? error.message : String(error)}</p>
      : <LoadingSpinner className="p-6" text="Loading..." />;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ScraperCard status={data} sites={sites} onChanged={() => void mutate()} />
      <ScheduleCard status={data} sites={sites} onSaved={() => void mutate()} />
    </div>
  );
}
