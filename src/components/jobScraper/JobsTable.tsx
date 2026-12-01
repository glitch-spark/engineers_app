import type { ScrapedJob } from '../../api/endpoints';
import { SIZE_BAND_LABEL, ROLE_LABEL } from '../../lib/jobScraperFilters';
import { safeHref } from '../../lib/safeHref';
import LoadingSpinner from '../LoadingSpinner';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

const BADGE = 'rounded border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-xs';

export function JobsTable({ jobs, loading, error, onRetry, retrying }: { jobs: ScrapedJob[]; loading: boolean; error?: string; onRetry?: (id: string) => void; retrying?: ReadonlySet<string> }) {
  const alert = error ? <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {error}</p> : null;
  if (error && jobs.length === 0) return <div className="table-wrap">{alert}</div>;
  if (loading && jobs.length === 0) return <LoadingSpinner className="p-6" text="Loading..." />;
  return (
    <div className="table-wrap">
      {alert}
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>
            {['Posted', 'Title', 'Company', 'Size', 'Role', 'Seen on', '', 'Exported'].map((h) => (
              <th key={h || 'badges'} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="row-divider">
          {jobs.length === 0 ? (
            <tr>
              <td colSpan={8} className="p-6 text-sm text-muted">No jobs match these filters.</td>
            </tr>
          ) : (
            jobs.map((j) => (
              <tr key={j.id}>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(j.postedAt)}</td>
                <td className="px-3 py-2">
                  <a href={safeHref(j.url)} target="_blank" rel="noopener noreferrer" className="link">{j.title || (j.details === 'pending' ? '(details pending)' : '(no title)')}</a>
                </td>
                <td className="px-3 py-2">{j.company}</td>
                <td className="px-3 py-2">
                  <span className={BADGE} title={j.companySize ?? undefined}>{SIZE_BAND_LABEL[j.sizeBand]}</span>
                </td>
                <td className="px-3 py-2">{ROLE_LABEL[j.role]}</td>
                <td className="px-3 py-2">{j.sites.map((s) => s.site).join(', ')}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {j.applied && <span className={BADGE}>Applied</span>}
                    {j.possibleDuplicate && <span className={BADGE}>Possible duplicate</span>}
                    {j.manual && <span className={BADGE}>Manual</span>}
                    {(j.details === 'pending' || j.details === 'fetching') && <span className={BADGE}>Fetching details</span>}
                    {j.details === 'failed' && (
                      <>
                        <span className={BADGE} title={j.detailsError ?? undefined}>Details failed</span>
                        {onRetry && <button type="button" className="btn" disabled={retrying?.has(j.id)} onClick={() => onRetry(j.id)}>Retry</button>}
                      </>
                    )}
                    {j.details === 'closed' && <span className={BADGE}>Closed</span>}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(j.exportedAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
