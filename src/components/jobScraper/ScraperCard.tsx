import { useState } from 'react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import MultiSelect from '../MultiSelect';

export default function ScraperCard({ status, sites, onChanged }: { status: api.ScraperStatus; sites: string[]; onChanged: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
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
        <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => run(null)}>Run now: all sites</button>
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
    </section>
  );
}
