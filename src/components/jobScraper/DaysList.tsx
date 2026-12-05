import { useState } from 'react';
import useSWR from 'swr';
import { Link, useNavigate } from 'react-router-dom';
import * as api from '../../api/endpoints';
import { messageOf } from '../../lib/notify';
import LoadingSpinner from '../LoadingSpinner';
import { isActive } from './runStatus';
import { teamDay } from '../../lib/jobScraperFilters';

export const PILL = 'rounded border px-1.5 py-0.5 text-xs whitespace-nowrap';
export const PILL_PLAIN = `${PILL} border-zinc-200 dark:border-zinc-700`;
export const PILL_OK = `${PILL} border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-400`;
export const PILL_WARN = `${PILL} border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400`;
const n = (x: number) => x.toLocaleString('en-US');
/** "171 reads · $0.42"; null when the day had no AI readings. */
export const aiLine = (ai: api.ScrapeDay['ai']) => (ai.readings ? `${n(ai.readings)} reads · $${ai.costUsd.toFixed(2)}` : null);
const HEADERS = ['Day', 'Scrape', 'New', 'Review', 'Job Applies', 'AI', ''];

export function ScrapeCell({ scrape }: { scrape: api.ScrapeDay['scrape'] }) {
  if (!scrape) return <span className="text-muted">no scrape</span>;
  const running = isActive(scrape);
  const pct = scrape.sitesTotal ? Math.round((scrape.sitesDone / scrape.sitesTotal) * 100) : 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={running ? PILL_PLAIN : scrape.status === 'done' ? PILL_OK : PILL_WARN}>{scrape.status}</span>
      {running && (
        <>
          <span className="inline-block h-1.5 w-16 overflow-hidden rounded bg-zinc-200 dark:bg-zinc-700" aria-hidden>
            <span className="block h-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </span>
          <span className="text-muted">{scrape.sitesDone}/{scrape.sitesTotal}</span>
        </>
      )}
      {scrape.limits.length > 0 && <span className={PILL_WARN}>{scrape.limits.length} {scrape.limits.length === 1 ? 'limit' : 'limits'}</span>}
    </span>
  );
}

/** "Import manual jobs": any signed-in user pulls new rows from the manual sheet; the result stays inline. */
function ManualImport({ onImported }: { onImported: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<api.ManualImportResult | null>(null);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    try {
      setResult(await api.importManualJobs());
      onImported();
    } catch (e) {
      setResult(null);
      setError(messageOf(e, 'Import failed'));
    } finally {
      setBusy(false);
    }
  }
  const sheetUrl = result?.sheetUrl.startsWith('https://docs.google.com/') ? result.sheetUrl : null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={run}>{busy ? 'Importing…' : 'Import manual jobs'}</button>
      {result && (
        <span role="status">
          Imported {result.imported} · duplicates {result.duplicate} · skipped {result.skipped}{result.remaining > 0 && ` · ${result.remaining} more next time`}
        </span>
      )}
      {sheetUrl && <a href={sheetUrl} target="_blank" rel="noopener noreferrer" className="link">Open manual sheet</a>}
      {error && <span role="alert" className="text-red-700 dark:text-red-400">{error}</span>}
    </div>
  );
}

/** Job scraper default view: one row per day, newest first. Polls while a scrape is running. */
export default function DaysList() {
  const navigate = useNavigate();
  const { data, error, isLoading, mutate } = useSWR('job-scraper-days', () => api.listScrapeDays(30), {
    refreshInterval: (rows) => (rows?.some((r) => r.scrape && isActive(r.scrape)) ? 5000 : 0),
  });
  const gate = error && !data
    ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load days: {error instanceof Error ? error.message : String(error)}</p>
    : isLoading && !data ? <LoadingSpinner className="p-6" text="Loading..." /> : null;
  const today = teamDay();
  return (
    <>
    <ManualImport onImported={() => void mutate()} />
    {gate ?? (
    <div className="table-wrap">
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>{HEADERS.map((h) => <th key={h || 'open'} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="row-divider">
          {!data?.length ? (
            <tr><td colSpan={HEADERS.length} className="p-6 text-sm text-muted">No days yet. Jobs appear here once a scrape runs.</td></tr>
          ) : data.map((d) => (
            <tr key={d.day} className="cursor-pointer hover:bg-black/5 dark:hover:bg-white/5" onClick={() => navigate(`/job-scraper/days/${d.day}`)}>
              <td className="px-3 py-2 whitespace-nowrap"><b>{d.day}</b>{d.day === today && <span className="ml-1 text-muted">today</span>}</td>
              <td className="px-3 py-2"><ScrapeCell scrape={d.scrape} /></td>
              <td className="px-3 py-2">{n(d.newJobs)}</td>
              <td className="px-3 py-2">
                {d.approved + d.skipped === 0 ? <span className="text-muted">not started</span> : (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className={PILL_OK}>{n(d.approved)} ✓</span>
                    <span className={PILL_PLAIN}>{n(d.skipped)} ✗</span>
                    {d.toReview > 0 && <span className="text-muted">{n(d.toReview)} left</span>}
                  </span>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                {d.applied.people ? `${d.applied.people} ${d.applied.people === 1 ? 'person' : 'people'} · ${n(d.applied.jobs)} applied` : '—'}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-muted">
                {aiLine(d.ai) ?? '—'}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <Link className="link" to={`/job-scraper/days/${d.day}`} onClick={(e) => e.stopPropagation()}>Open ›</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    )}
    </>
  );
}
