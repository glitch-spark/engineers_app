import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { formatDateTime } from '../../lib/dates';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { ErrorState, LoadingState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import { StatusBadge, fmtDays, isActive, triggerLabel } from './runStatus';

/** One scrape run, per site. `canRun`: who may cancel it — the panel passes its own (admins, interview managers and
 *  people an admin gave the right); without it, admins only. */
export default function RunDetail({ runId, onClose, onChanged, canRun }: { runId: string; onClose: () => void; onChanged: () => void; canRun?: boolean }) {
  const { data: run, error, mutate, isValidating } = useSWR(['job-scraper-run', runId] as const, () => api.getScrapeRun(runId), {
    refreshInterval: (d) => (d && isActive(d) ? 5000 : 0),
  });
  const [ask, confirmDialog] = useConfirmDialog();
  const isAdmin = useAuth().user?.role === 'admin';
  const mayCancel = canRun ?? isAdmin;

  async function cancel() {
    const ok = await ask({
      title: 'Cancel this run?',
      body: <p>The scraper stops after the site it is on. Jobs already found are kept.</p>,
      confirmLabel: 'Yes, cancel run',
      busyLabel: 'Canceling…',
      action: () => api.cancelScrapeRun(runId),
    });
    if (!ok) return;
    notify.success('Cancel requested');
    void mutate();
    onChanged();
  }

  const active = !!run && isActive(run);
  return (
    <SidePanel
      open
      wide
      title="Run detail"
      subtitle={run && `${triggerLabel(run)} · ${formatDateTime(parseUtc(run.startedAt ?? run.createdAt))}`}
      onClose={onClose}
      footer={run && active && mayCancel ? (
        <Button variant="outline" className="text-red-700 dark:text-red-400" disabled={run.cancelRequested} onClick={() => void cancel()}>Cancel run</Button>
      ) : undefined}
    >
      {!run ? (
        error
          ? <ErrorState title="Couldn't load this run" error={error} onRetry={() => void mutate()} retrying={isValidating} />
          : <LoadingState label="Loading the run…" />
      ) : (
        <div className="space-y-3">
          <StatusBadge run={run} />
          {run.ageDays != null && <p className="text-sm text-muted">Jobs posted in the last {fmtDays(run.ageDays)}</p>}
          {run.status === 'queued' && (
            <p className="text-sm text-muted">Waiting for the scraper to pick up this run. It starts at the scraper's next check-in (about once a minute while it is online).</p>
          )}
          <div className="table-wrap">
            <table className="min-w-full text-sm">
              <thead className="table-head">
                <tr>{['Site', 'Status', 'Found', 'New', 'Duplicates', '≤1k', 'Error / note'].map((h, i) => (
                  <th key={h} className={`whitespace-nowrap px-3 py-2 font-medium ${i >= 2 && i <= 5 ? 'text-right' : ''}`}>{h}</th>
                ))}</tr>
              </thead>
              <tbody className="row-divider">
                {run.perSite.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-4 text-sm text-muted">No site has reported yet.</td></tr>
                )}
                {run.perSite.map((p) => (
                  <tr key={p.site}>
                    <td className="px-3 py-2">{p.site}</td>
                    <td className="px-3 py-2">{p.status}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.found}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.new}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.duplicate}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.le1k}</td>
                    <td className="px-3 py-2">
                      {p.error && <div className="break-words text-red-700 dark:text-red-400">{p.error}</div>}
                      {excludedNote(p.excluded) && <div className="text-xs text-muted">{excludedNote(p.excluded)}</div>}
                      {!!p.limits?.length && (
                        <div>
                          <span className="badge-warning">limit hit</span>
                          <ul className="mt-0.5 text-xs text-muted">{p.limits.map((l) => <li key={l}>{l}</li>)}</ul>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {confirmDialog}
    </SidePanel>
  );
}

function excludedNote(ex?: Record<string, number>): string | null {
  const parts = Object.entries(ex ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!parts.length) return null;
  const total = parts.reduce((n, [, c]) => n + c, 0);
  return `Agent filter excluded ${total} (${parts.map(([k, n]) => `${k} ${n}`).join(', ')})`;
}
