import useSWR from 'swr';
import { useSearchParams } from 'react-router-dom';
import * as api from '../api/endpoints';
import PageHeader from '../components/PageHeader';
import Tabs from '../components/Tabs';
import RunsTab from '../components/jobScraper/RunsTab';
import JobsTab from '../components/jobScraper/JobsTab';
import SitesTab from '../components/jobScraper/SitesTab';
import DaysList from '../components/jobScraper/DaysList';

// Runs and Jobs stay until All jobs replaces them.
const TABS = [{ key: 'days', label: 'Days' }, { key: 'runs', label: 'Runs' }, { key: 'jobs', label: 'Jobs' }, { key: 'sites', label: 'Sites' }];
const DAYS = [7, 14, 30];

// `tab` and `days` live in the URL next to the Jobs filters; useUrlFilters ignores keys it doesn't own.
export default function JobScraper() {
  const [params, setParams] = useSearchParams();
  const t = params.get('tab');
  const tab = t === 'sites' || t === 'jobs' || t === 'runs' ? t : 'days';
  const daysParam = Number(params.get('days'));
  const days = DAYS.includes(daysParam) ? daysParam : 7;

  const { data, error } = useSWR(['job-scraper-summary', days] as const, () => api.getScraperSummary(days));

  function update(fn: (p: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    fn(next);
    setParams(next, { replace: true });
  }

  return (
    <div>
      <PageHeader title="Job scraper" />
      <p className="-mt-4 mb-6 text-sm text-muted">Jobs scraped from the job sites, stored in Engineer.</p>
      <Tabs tabs={TABS} value={tab} onChange={(t) => update((p) => p.set('tab', t))} ariaLabel="Job scraper sections">
        {tab === 'days' ? (
          <DaysList />
        ) : tab === 'runs' ? (
          <RunsTab sites={data?.sites.map((s) => s.site) ?? []} />
        ) : tab === 'jobs' ? (
          <JobsTab sites={data?.sites.map((s) => s.site) ?? []} />
        ) : (
          <SitesTab
            days={days}
            onDays={(d) => update((p) => (d === 7 ? p.delete('days') : p.set('days', String(d))))}
            summary={data}
            error={error ? (error instanceof Error ? error.message : String(error)) : undefined}
            onSite={(site) => update((p) => { p.set('tab', 'jobs'); p.set('site', site); p.delete('page'); })}
          />
        )}
      </Tabs>
    </div>
  );
}
