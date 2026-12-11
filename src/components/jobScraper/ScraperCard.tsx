import { useState, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import * as api from '../../api/endpoints';
import { formatDateTime } from '../../lib/dates';
import { notify } from '../../lib/notify';
import { parseUtc } from '../../lib/jobScraperFilters';
import { groupSites } from '../../lib/scraperSiteGroups';
import Button from '../Button';
import { useConfirmDialog } from '../useConfirmDialog';
import RunDetail from './RunDetail';
import SiteGroups from './SiteGroups';

/** Green/grey dot with "Online · last check-in" or "Offline since". */
export function OnlineStatus({ status }: { status: api.ScraperStatus }) {
  const seen = status.lastSeenAt ? parseUtc(status.lastSeenAt) : null;
  const ago = seen ? Math.max(0, Math.round((Date.now() - seen.getTime()) / 1000)) : null;
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${status.online ? 'bg-emerald-500' : 'bg-zinc-400'}`} aria-hidden="true" />
      {status.online
        ? <span>Online · last check-in {ago} s ago</span>
        : <span>Offline{seen ? ` since ${formatDateTime(seen)}` : ''}</span>}
    </span>
  );
}

/** The Scraper side panel's run controls: sites are ticked in groups (with 30-day `counts`), `links` sit beside the site
 *  filter and ticked sites run from a sticky bar. `canRun`: admins, interview managers and people an admin gave the right (the run buttons and site ticks are hidden otherwise).
 *  Run and Cancel run ask first; the question stays open with a busy button until the request lands and shows a failure. */
export default function ScraperCard({ status, sites, onChanged, counts, links, canRun }: {
  status: api.ScraperStatus; sites: string[]; onChanged: () => void;
  counts: api.ScraperSiteSummary[]; links: ReactNode; canRun: boolean;
}) {
  const [ticked, setPicked] = useState<string[]>([]);
  const picked = ticked.filter((id) => sites.includes(id)); // a refreshed site list drops ids the scraper no longer runs
  const [filter, setFilter] = useState('');
  const [view, setView] = useState(false);
  const [ask, confirmDialog] = useConfirmDialog();
  const [starting, setStarting] = useState(false);
  const active = !!status.activeRun;
  const reason = active ? 'A run is in progress' : '';

  async function run() {
    const s = picked;
    const word = s.length === 1 ? 'site' : 'sites';
    const ok = await ask({
      title: `Run ${s.length} ${word}?`,
      tone: 'default',
      body: <p>Start a scrape of the {s.length} ticked {word} now?</p>,
      confirmLabel: 'Run',
      busyLabel: 'Starting…',
      action: async () => {
        setStarting(true);
        try { await api.startScrapeRun(s); } finally { setStarting(false); }
      },
    });
    if (!ok) return;
    setPicked([]);
    notify.success(status.online ? 'Run queued' : 'Queued — will start when the scraper checks in');
    onChanged();
  }

  async function cancel() {
    const id = status.activeRun!.id;
    const ok = await ask({
      title: 'Cancel this run?',
      body: <p>The scraper stops after the site it is on. Jobs already found are kept.</p>,
      confirmLabel: 'Yes, cancel run',
      busyLabel: 'Canceling…',
      action: () => api.cancelScrapeRun(id),
    });
    if (!ok) return;
    notify.success('Cancel requested');
    onChanged();
  }

  const disabled = starting || active;

  return (
    <section className="space-y-3" aria-label="Scraper">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" className="input ml-auto w-48 text-sm" placeholder="Filter sites…" aria-label="Filter sites" autoComplete="off"
          value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="text-xs">{links}</div>
      </div>
      {reason && <p className="text-xs text-muted">{reason}</p>}
      {status.activeRun && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setView(true)}>View run</Button>
          {canRun && (
            <Button variant="outline" className="text-red-700 dark:text-red-400" disabled={status.activeRun.cancelRequested} onClick={() => void cancel()}>
              Cancel run
            </Button>
          )}
        </div>
      )}
      <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <SiteGroups groups={groupSites(sites, counts, status.siteRuns ?? {})} picked={picked} onPicked={setPicked} disabled={disabled} filter={filter} selectable={canRun} />
      </div>
      {canRun && (
        <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-zinc-200 bg-white px-4 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-950">
          {picked.length > 0 && <button type="button" className="link" onClick={() => setPicked([])}>Clear</button>}
          <Button className="ml-auto" icon={<Play className="h-4 w-4" aria-hidden />} busy={starting} busyLabel="Starting…" disabled={disabled || !picked.length}
            onClick={() => void run()}>
            Run selected ({picked.length})
          </Button>
        </div>
      )}
      {view && status.activeRun && <RunDetail runId={status.activeRun.id} canRun={canRun} onClose={() => setView(false)} onChanged={onChanged} />}
      {confirmDialog}
    </section>
  );
}
