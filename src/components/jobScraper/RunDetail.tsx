import { Link } from 'react-router-dom';
import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import ConfirmDialog from '../ConfirmDialog';
import LoadingSpinner from '../LoadingSpinner';
import SidePanel from '../SidePanel';
import { StatusBadge, fmtDays, isActive, triggerLabel } from './runStatus';

/** `onViewJobs`: View jobs (the run's jobs on Jobs › All jobs) was followed. */
export default function RunDetail({ runId, onClose, onChanged, onViewJobs }: { runId: string; onClose: () => void; onChanged: () => void; onViewJobs?: () => void }) {
  const { data: run, error, mutate } = useSWR(['job-scraper-run', runId] as const, () => api.getScrapeRun(runId), {
    refreshInterval: (d) => (d && isActive(d) ? 5000 : 0),
  });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function cancel() {
    setBusy(true);
    try {
      await api.cancelScrapeRun(runId);
      notify.success('Cancel requested');
      void mutate();
      onChanged();
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const active = !!run && isActive(run);
  return (
    <SidePanel
      open
      wide
      title="Run detail"
      subtitle={run && `${triggerLabel(run)} · ${parseUtc(run.startedAt ?? run.createdAt).toLocaleString()}`}
      onClose={onClose}
      footer={run && (
        <div className="flex items-center justify-between gap-2">
          <Link className="btn" to={`/jobs?step=all-jobs&run=${encodeURIComponent(run.id)}`} onClick={onViewJobs}>View jobs</Link>
          {active && <button type="button" className="btn" disabled={run.cancelRequested} onClick={() => setConfirming(true)}>Cancel run</button>}
        </div>
      )}
    >
      {!run ? (
        error
          ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load run: {error instanceof Error ? error.message : String(error)}</p>
          : <LoadingSpinner className="p-6" text="Loading..." />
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
                <tr>{['Site', 'Status', 'Found', 'New', 'Duplicates', '≤1k', 'Error / note'].map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
              </thead>
              <tbody className="row-divider">
                {run.perSite.map((p) => (
                  <tr key={p.site}>
                    <td className="px-3 py-2">{p.site}</td>
                    <td className="px-3 py-2">{p.status}</td>
                    <td className="px-3 py-2">{p.found}</td>
                    <td className="px-3 py-2">{p.new}</td>
                    <td className="px-3 py-2">{p.duplicate}</td>
                    <td className="px-3 py-2">{p.le1k}</td>
                    <td className="px-3 py-2">
                      {p.error && <div className="text-red-700 dark:text-red-400">{p.error}</div>}
                      {!!p.limits?.length && (
                        <div>
                          <span className="rounded border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-400">limit hit</span>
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
      <ConfirmDialog
        open={confirming}
        title="Cancel this run?"
        body={<p>The scraper stops after the site it is on. Jobs already found are kept.</p>}
        confirmLabel="Yes, cancel run"
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setConfirming(false)}
      />
    </SidePanel>
  );
}
