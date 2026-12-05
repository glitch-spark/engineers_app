import type { ScrapeRun } from '../../api/endpoints';

export const isActive = (r: Pick<ScrapeRun, 'status'>) => ['queued', 'claimed', 'running'].includes(r.status);

export const triggerLabel = (r: ScrapeRun) =>
  r.trigger === 'schedule' ? 'Schedule' : r.requestedByName ? `Run now (${r.requestedByName})` : 'Run now';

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
