import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import ConfirmDialog from '../ConfirmDialog';
import MultiSelect from '../MultiSelect';
import RunDetail from './RunDetail';
import { isActive } from './runStatus';

export default function ScraperCard({ status, sites, onChanged }: { status: api.ScraperStatus; sites: string[]; onChanged: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const { data: days } = useSWR('job-scraper-days', () => api.listScrapeDays(30));
  const tz = status.schedule.timezone;
  const today = days?.find((d) => d.day === new Date().toLocaleDateString('en-CA', { timeZone: tz }));
  const done = today?.scrape?.finishedAt && !isActive(today.scrape) ? today : null;
  const active = !!status.activeRun;
  const reason = active ? 'A run is in progress' : '';

  async function run(s: string[] | null) {
    setBusy(true);
    try {
      await api.startScrapeRun(s);
      if (s) setPicked([]);
      notify.success(status.online ? 'Run queued' : 'Queued — will start when the scraper checks in');
    } catch (e) {
      notify.error(e); // 409 carries the API message
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await api.cancelScrapeRun(status.activeRun!.id);
      notify.success('Cancel requested');
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
      setConfirming(false);
      onChanged();
    }
  }

  const seen = status.lastSeenAt ? parseUtc(status.lastSeenAt) : null;
  const ago = seen ? Math.max(0, Math.round((Date.now() - seen.getTime()) / 1000)) : null;
  const disabled = busy || active;

  return (
    <section className="card p-4 space-y-3" aria-label="Scraper">
      <div className="flex items-center gap-2 text-sm">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${status.online ? 'bg-green-500' : 'bg-gray-400'}`} aria-hidden="true" />
        {status.online
          ? <span>Online · last check-in {ago} s ago</span>
          : <span>Offline{seen ? ` since ${seen.toLocaleString()}` : ''}</span>}
      </div>
      <div className="text-sm text-muted">Size fill: {status.sizeFillRunning ? 'running' : 'idle'}</div>
      <div className="flex flex-wrap items-end gap-2">
        <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => setConfirmAll(true)}>Run now: all sites</button>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-[16rem] flex-1">
          <MultiSelect ariaLabel="Sites to run" placeholder="Pick sites…" value={picked} onChange={setPicked}
            options={sites.map((s) => ({ value: s, label: s }))} disabled={disabled || !sites.length} />
        </div>
        <button type="button" className="btn" disabled={disabled || !picked.length} onClick={() => run(picked)}>
          {picked.length > 1 ? `Run ${picked.length} sites` : 'Run selected site'}
        </button>
      </div>
      {reason && <p className="text-xs text-muted">{reason}</p>}
      {status.activeRun && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => setView(true)}>View run</button>
          <button type="button" className="btn" disabled={busy || status.activeRun.cancelRequested} onClick={() => setConfirming(true)}>Cancel run</button>
        </div>
      )}
      {view && status.activeRun && <RunDetail runId={status.activeRun.id} onClose={() => setView(false)} onChanged={onChanged} />}
      <ConfirmDialog
        open={confirmAll}
        title={done ? 'Re-run all sites?' : 'Run all sites?'}
        tone="default"
        body={<p>{done
          ? `Today's scrape already finished at ${parseUtc(done.scrape!.finishedAt!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz })} (${done.newJobs} new jobs). Re-run all sites? It takes about 3–4 hours and only adds jobs posted since.`
          : 'Run all sites now? It takes about 3–4 hours.'}</p>}
        confirmLabel={done ? 'Re-run all sites' : 'Run all sites'}
        onConfirm={() => { setConfirmAll(false); void run(null); }}
        onCancel={() => setConfirmAll(false)}
      />
      <ConfirmDialog
        open={confirming}
        title="Cancel this run?"
        body={<p>The scraper stops after the site it is on. Jobs already found are kept.</p>}
        confirmLabel="Yes, cancel run"
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
