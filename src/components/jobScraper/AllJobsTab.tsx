import { useState } from 'react';
import useSWR from 'swr';
import { Link, useSearchParams } from 'react-router-dom';
import * as api from '../../api/endpoints';
import { parseUtc } from '../../lib/jobScraperFilters';
import SearchFilter from '../filters/SearchFilter';
import Pagination from '../Pagination';
import { JobsTable, type ExtraColumn } from './JobsTable';

const dayColumn: ExtraColumn<api.ScrapedJob> = {
  header: 'Day',
  cell: (j) => {
    const day = parseUtc(j.firstSeenAt).toLocaleDateString('en-CA');
    return <Link className="link whitespace-nowrap" to={`/job-scraper/days/${day}`}>{day} ›</Link>;
  },
};

/** Search every stored job. Skipped and applied jobs are hidden unless asked for. `q`, `site` and `show` live in the URL. */
export default function AllJobsTab() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const site = params.get('site') ?? '';
  const showAll = params.get('show') === 'all';
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const query: api.ScrapedJobsParams = { q, site, page, limit, sort: 'seen', ...(showAll ? { show: 'all' as const } : {}) };

  const { data, error, isLoading } = useSWR(['job-scraper-jobs', query] as const, () => api.listScrapedJobs(query), {
    keepPreviousData: true,
  });

  function set(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <SearchFilter label="Search" value={q} onChange={(v) => set('q', v)} placeholder="Title or company…" maxLength={100} />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={showAll} onChange={(e) => set('show', e.target.checked ? 'all' : '')} />
          Show skipped and applied
        </label>
        {site && (
          <span className="inline-flex items-center gap-1 rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-xs">
            Site {site}
            <button type="button" className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10" aria-label="Clear site filter" onClick={() => set('site', '')}>×</button>
          </span>
        )}
      </div>
      <JobsTable jobs={data?.jobs ?? []} loading={isLoading} extraColumns={[dayColumn]}
        error={error ? (error instanceof Error ? error.message : 'Unknown error') : undefined} />
      <Pagination info={data?.pagination} onPage={setPage} pageSize={limit}
        onPageSize={(n) => { setLimit(n); setPage(1); }} label="Jobs pagination" />
    </div>
  );
}
