import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { parseUtc, teamDay } from '../../lib/jobScraperFilters';
import { groupSites } from '../../lib/scraperSiteGroups';
import ConfirmDialog from '../ConfirmDialog';
import MultiSelect from '../MultiSelect';
import RunDetail from './RunDetail';
import SiteGroups from './SiteGroups';

/** Green/grey dot with "Online · last check-in" or "Offline since". */
export function OnlineStatus({ status, short }: { status: api.ScraperStatus; short?: boolean }) {
  const seen = status.lastSeenAt ? parseUtc(status.lastSeenAt) : null;
  const ago = seen ? Math.max(0, Math.round((Date.now() - seen.getTime()) / 1000)) : null;
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${status.online ? 'bg-green-500' : 'bg-gray-400'}`} aria-hidden="true" />
      {status.online
        ? <span>Online · last check-in {ago} s ago</span>
        : <span>Offline{seen ? ` since ${(short ? seen.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : seen.toLocaleString())}` : ''}</span>}
    </span>
  );
}

/** `panel`: the Jobs page side panel; sites are ticked in groups (with 30-day `counts`), `links` sit beside the site filter
 *  and ticked sites run from a sticky bar. */
export default function ScraperCard({ status, sites, onChanged, panel }: {
  status: api.ScraperStatus; sites: string[]; onChanged: () => void;
  panel?: { counts: api.ScraperSiteSummary[]; links: ReactNode };
}) {
  const [ticked, setPicked] = useState<string[]>([]);
  const picked = ticked.filter((id) => sites.includes(id)); // a refreshed site list drops ids the scraper no longer runs
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const { data: days, mutate } = useSWR('job-scraper-days', () => api.listScrapeDays(30));
  const tz = status.schedule.timezone;
  const today = days?.find((d) => d.day === teamDay(tz));
  const doneAt = today?.scrape?.allSitesDone?.finishedAt;
  const done = doneAt ? today : null;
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

  const disabled = busy || active;
  const askAll = () => { void mutate(); setConfirmAll(true); };

  return (
    <section className={panel ? 'space-y-3' : 'card p-4 space-y-3'} aria-label="Scraper">
      {panel ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={disabled} onClick={askAll}>Run all sites</button>
          <input type="search" className="input ml-auto w-48 text-sm" placeholder="🔍 Filter sites…" aria-label="Filter sites"
            value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="text-xs">{panel.links}</div>
        </div>
      ) : (<>
        <div className="text-sm"><OnlineStatus status={status} /></div>
        <div className="text-sm text-muted">Size fill: {status.sizeFillRunning ? 'running' : 'idle'}</div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" className="btn btn-primary" disabled={disabled} onClick={askAll}>Run now: all sites</button>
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
      </>)}
      {reason && <p className="text-xs text-muted">{reason}</p>}
      {status.activeRun && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => setView(true)}>View run</button>
          <button type="button" className="btn" disabled={busy || status.activeRun.cancelRequested} onClick={() => setConfirming(true)}>Cancel run</button>
        </div>
      )}
      {panel && (
        <div className="border-t border-black/10 pt-3 dark:border-white/10">
          <SiteGroups groups={groupSites(sites, panel.counts, status.siteRuns ?? {})} picked={picked} onPicked={setPicked} disabled={disabled} filter={filter} />
        </div>
      )}
      {panel && (
        <div className={`-mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-black/10 px-4 py-3 text-sm dark:border-white/10 ${
          picked.length ? 'sticky -bottom-4 bg-white dark:bg-zinc-950' : ''}`}>
          <Link to="/job-scraper?tab=all" className="link">Browse all scraped jobs <span aria-hidden="true">↗</span></Link>
          {picked.length > 0 && <>
            <button type="button" className="link ml-auto" onClick={() => setPicked([])}>Clear</button>
            <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => run(picked)}>
              <span aria-hidden="true">▶ </span>Run {picked.length} selected
            </button>
          </>}
        </div>
      )}
      {view && status.activeRun && <RunDetail runId={status.activeRun.id} onClose={() => setView(false)} onChanged={onChanged} />}
      <ConfirmDialog
        open={confirmAll}
        title={done ? 'Re-run all sites?' : 'Run all sites?'}
        tone="default"
        body={<p>{done
          ? `Today's scrape already finished at ${parseUtc(doneAt!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz })} (${done.newJobs} new jobs). Re-run all sites? It takes about 3–4 hours and only adds jobs posted since.`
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
