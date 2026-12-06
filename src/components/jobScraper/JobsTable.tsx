import type { ReactNode } from 'react';
import type { ScrapedJob } from '../../api/endpoints';
import { SIZE_BAND_LABEL, ROLE_LABEL } from '../../lib/jobScraperFilters';
import { safeHref } from '../../lib/safeHref';
import LoadingSpinner from '../LoadingSpinner';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

const BADGE = 'rounded border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-xs';

export type ExtraColumn<J> = { header: string; cell: (job: J) => ReactNode };

/** `selected` + `onSelect` add a checkbox column; `extraColumns` are appended after the built-in ones. */
export function JobsTable<J extends ScrapedJob>({ jobs, loading, error, onRetry, retrying, selected, onSelect, extraColumns = [], onOpen, selectedId }: {
  jobs: J[]; loading: boolean; error?: string; onRetry?: (id: string) => void; retrying?: ReadonlySet<string>;
  selected?: ReadonlySet<string>; onSelect?: (ids: string[], on: boolean) => void; extraColumns?: ExtraColumn<J>[];
  /** Row click (or its Open button) opens the review panel; `selectedId` marks the open row. */
  onOpen?: (id: string) => void; selectedId?: string | null;
}) {
  const selectable = !!(selected && onSelect);
  const allOn = selectable && jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  const headers = ['Posted', 'Title', 'Company', 'Size', 'Role', 'Seen on', '', 'Exported', ...extraColumns.map((c) => c.header)];
  const alert = error ? <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {error}</p> : null;
  if (error && jobs.length === 0) return <div className="table-wrap">{alert}</div>;
  if (loading && jobs.length === 0) return <LoadingSpinner className="p-6" text="Loading..." />;
  return (
    <div className="table-wrap">
      {alert}
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>
            {selectable && (
              <th className="w-8 px-3 py-2">
                <input type="checkbox" aria-label="Select all on this page" checked={allOn} disabled={!jobs.length}
                  onChange={(e) => onSelect(jobs.map((j) => j.id), e.target.checked)} />
              </th>
            )}
            {headers.map((h) => (
              <th key={h || 'badges'} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="row-divider">
          {jobs.length === 0 ? (
            <tr>
              <td colSpan={headers.length + (selectable ? 1 : 0)} className="p-6 text-sm text-muted">No jobs match these filters.</td>
            </tr>
          ) : (
            jobs.map((j) => (
              <tr key={j.id} className={[onOpen && 'cursor-pointer', j.id === selectedId && 'bg-black/5 dark:bg-white/10'].filter(Boolean).join(' ') || undefined}
                onClick={onOpen && ((e) => { if (!(e.target as HTMLElement).closest('a,button,input,select,textarea,label')) onOpen(j.id); })}>
                {selectable && (
                  <td className="px-3 py-2">
                    <input type="checkbox" aria-label={`Select ${j.title || j.url}`} checked={selected.has(j.id)}
                      onChange={(e) => onSelect([j.id], e.target.checked)} />
                  </td>
                )}
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(j.postedAt)}</td>
                <td className="px-3 py-2">
                  <a href={safeHref(j.url)} target="_blank" rel="noopener noreferrer" className="link">{j.title || (j.details === 'pending' ? '(details pending)' : '(no title)')}</a>
                  {j.manual && j.addedBy && <div className="text-xs text-muted">Added by {j.addedBy}</div>}
                  {onOpen && <button type="button" className="link text-xs" aria-label={`Open ${j.title || j.url}`} onClick={() => onOpen(j.id)}>Open</button>}
                </td>
                <td className="px-3 py-2">{j.company}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className={BADGE} title={j.companySize ?? undefined}>{SIZE_BAND_LABEL[j.sizeBand]}</span>
                </td>
                <td className="px-3 py-2">{ROLE_LABEL[j.role]}</td>
                <td className="px-3 py-2">{j.sites.map((s) => s.site).join(', ')}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {j.applied && <span className={BADGE}>Applied</span>}
                    {j.possibleDuplicate && <span className={BADGE}>Possible duplicate</span>}
                    {j.manual && <span className={BADGE}>manual</span>}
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
                {extraColumns.map((c) => <td key={c.header} className="px-3 py-2">{c.cell(j)}</td>)}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
