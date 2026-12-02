import type { ScrapeRun, ScrapeRunRow } from '../../api/endpoints';
import { parseUtc } from '../../lib/jobScraperFilters';
import LoadingSpinner from '../LoadingSpinner';

export const isActive = (r: Pick<ScrapeRun, 'status'>) => ['queued', 'claimed', 'running'].includes(r.status);

export const fmtDuration = (s: number | null) => (s == null ? '—' : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

export const triggerLabel = (r: ScrapeRun) =>
  r.trigger === 'schedule' ? 'Schedule' : r.requestedByName ? `Run now (${r.requestedByName})` : 'Run now';

// An active "all" run's site list grows as sites start, so a total would mislead.
const sitesLabel = (r: ScrapeRun) => {
  if (r.sites.length === 1 && r.sites[0] !== 'all') return r.sites[0];
  const done = r.perSite.filter((p) => p.status === 'done').length;
  if (r.sites[0] !== 'all') return `${done} / ${r.sites.length}`; // several picked sites: the total is known up front
  if (!r.perSite.length) return 'All';
  return isActive(r) ? `${done} done` : `${done} / ${r.perSite.length}`;
};

export const fmtDays = (n: number | null) => (n == null ? '—' : n === 1 ? '1 day' : `${n} days`);

export function StatusBadge({ run }: { run: ScrapeRun }) {
  const limits = run.perSite.reduce((n, p) => n + (p.limits?.length ?? 0), 0);
  const bad = run.status === 'failed' || run.status === 'stopped';
  return (
    <div>
      <span className="rounded border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-xs">{run.status}</span>
      {limits > 0 && <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">· {limits} {limits === 1 ? 'limit' : 'limits'}</span>}
      {bad && run.stopReason && <div className="mt-0.5 text-xs text-muted">{run.stopReason}</div>}
    </div>
  );
}

const HEADERS = ['Started', 'Trigger', 'Sites', 'Found', 'New', 'Duplicates', '≤1k', 'Window', 'Status', 'Duration'];

export function RunsTable({ runs, loading, error, onSelect }: {
  runs: ScrapeRunRow[]; loading: boolean; error?: string; onSelect: (id: string) => void;
}) {
  const alert = error ? <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load runs: {error}</p> : null;
  if (error && runs.length === 0) return <div className="table-wrap">{alert}</div>;
  if (loading && runs.length === 0) return <LoadingSpinner className="p-6" text="Loading..." />;
  return (
    <div className="table-wrap">
      {alert}
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>{HEADERS.map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="row-divider">
          {runs.length === 0 ? (
            <tr><td colSpan={HEADERS.length} className="p-6 text-sm text-muted">No runs yet.</td></tr>
          ) : runs.map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900" tabIndex={0}
              onClick={() => onSelect(r.id)}
              onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(r.id); } }}>
              <td className="px-3 py-2 whitespace-nowrap">{parseUtc(r.startedAt ?? r.createdAt).toLocaleString()}</td>
              <td className="px-3 py-2">{triggerLabel(r)}</td>
              <td className="px-3 py-2 whitespace-nowrap">{sitesLabel(r)}</td>
              <td className="px-3 py-2">{r.totals.found}</td>
              <td className="px-3 py-2">{r.totals.new}</td>
              <td className="px-3 py-2">{r.totals.duplicate}</td>
              <td className="px-3 py-2">{r.totals.le1k}</td>
              <td className="px-3 py-2 whitespace-nowrap">{fmtDays(r.ageDays)}</td>
              <td className="px-3 py-2"><StatusBadge run={r} /></td>
              <td className="px-3 py-2 whitespace-nowrap">{fmtDuration(r.durationSeconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
