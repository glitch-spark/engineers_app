import { useState, type ReactNode } from 'react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import { groupSites } from '../../lib/scraperSiteGroups';
import ConfirmDialog from '../ConfirmDialog';
import RunDetail from './RunDetail';
import SiteGroups from './SiteGroups';

/** Green/grey dot with "Online · last check-in" or "Offline since". */
export function OnlineStatus({ status }: { status: api.ScraperStatus }) {
  const seen = status.lastSeenAt ? parseUtc(status.lastSeenAt) : null;
  const ago = seen ? Math.max(0, Math.round((Date.now() - seen.getTime()) / 1000)) : null;
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${status.online ? 'bg-green-500' : 'bg-gray-400'}`} aria-hidden="true" />
      {status.online
        ? <span>Online · last check-in {ago} s ago</span>
        : <span>Offline{seen ? ` since ${seen.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}</span>}
    </span>
  );
}

/** The Scraper side panel's run controls: sites are ticked in groups (with 30-day `counts`), `links` sit beside the site
 *  filter and ticked sites run from a sticky bar. `canRun`: admins, interview managers and people an admin gave the right (the run buttons and site ticks are hidden otherwise). */
export default function ScraperCard({ status, sites, onChanged, counts, links, canRun }: {
  status: api.ScraperStatus; sites: string[]; onChanged: () => void;
  counts: api.ScraperSiteSummary[]; links: ReactNode; canRun: boolean;
}) {
  const [ticked, setPicked] = useState<string[]>([]);
  const picked = ticked.filter((id) => sites.includes(id)); // a refreshed site list drops ids the scraper no longer runs
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);
  const active = !!status.activeRun;
  const reason = active ? 'A run is in progress' : '';

  async function run(s: string[]) {
    setBusy(true);
    try {
      await api.startScrapeRun(s);
      setPicked([]);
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

  const disabled = busy || active;

  return (
    <section className="space-y-3" aria-label="Scraper">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" className="input ml-auto w-48 text-sm" placeholder="🔍 Filter sites…" aria-label="Filter sites"
          value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="text-xs">{links}</div>
      </div>
      {reason && <p className="text-xs text-muted">{reason}</p>}
      {status.activeRun && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => setView(true)}>View run</button>
          {canRun && <button type="button" className="btn-outline text-red-600 dark:text-red-400" disabled={busy || status.activeRun.cancelRequested} onClick={() => setConfirming(true)}>Cancel run</button>}
        </div>
      )}
      <div className="border-t border-black/10 pt-3 dark:border-white/10">
        <SiteGroups groups={groupSites(sites, counts, status.siteRuns ?? {})} picked={picked} onPicked={setPicked} disabled={disabled} filter={filter} selectable={canRun} />
      </div>
      {canRun && (
        <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-black/10 bg-white px-4 py-3 text-sm dark:border-white/10 dark:bg-zinc-950">
          {picked.length > 0 && <button type="button" className="link" onClick={() => setPicked([])}>Clear</button>}
          <button type="button" className="btn btn-primary ml-auto" disabled={disabled || !picked.length} onClick={() => setConfirmRun(true)}>
            <span aria-hidden="true">▶ </span>Run selected ({picked.length})
          </button>
        </div>
      )}
      {view && status.activeRun && <RunDetail runId={status.activeRun.id} onClose={() => setView(false)} onChanged={onChanged} />}
      <ConfirmDialog
        open={confirmRun}
        title={`Run ${picked.length} ${picked.length === 1 ? 'site' : 'sites'}?`}
        tone="default"
        body={<p>Start a scrape of the {picked.length} ticked {picked.length === 1 ? 'site' : 'sites'} now?</p>}
        confirmLabel="Run"
        onConfirm={() => { setConfirmRun(false); void run(picked); }}
        onCancel={() => setConfirmRun(false)}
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
