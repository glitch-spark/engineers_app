import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { relativeTime } from '../../lib/bidsWords';
import { parseUtc } from '../../lib/jobScraperFilters';
import { OTHER, UNAVAILABLE, type SiteGroup, type SiteRow } from '../../lib/scraperSiteGroups';

const fmt = (n: number) => n.toLocaleString('en-US');
const STALE_MS = 3 * 86_400_000;

function LastRun({ run }: { run: SiteRow['run'] }) {
  if (!run) return <span className="text-muted"><span aria-hidden="true">—</span><span className="sr-only">never</span></span>;
  const at = run.finishedAt ? parseUtc(run.finishedAt) : null;
  const when = at ? relativeTime(at.toISOString(), Date.now()) : '';
  if (run.status === 'failed') {
    return <span className="text-amber-700 dark:text-amber-300">⚠ failed{when && ` ${when}`}{run.error && ` — ${run.error}`}</span>;
  }
  if (at && Date.now() - at.getTime() > STALE_MS) return <span className="text-amber-700 dark:text-amber-300">stale · last ok {when}</span>;
  return <span className="text-emerald-700 dark:text-emerald-400">✓ {when || 'done'}</span>;
}

function Group({ group, picked, onChange, disabled, filtering, selectable }: {
  group: SiteGroup; picked: Set<string>; onChange: (ids: string[], on: boolean) => void; disabled: boolean; filtering: boolean; selectable: boolean;
}) {
  const runnable = group.name !== UNAVAILABLE;
  const [open, setOpen] = useState(group.name !== OTHER && runnable);
  const [openFiltered, setOpenFiltered] = useState(true); // matching groups open while filtering, each still collapsible
  const shown = filtering ? openFiltered : open;
  const labelId = useId();
  const ids = group.sites.flatMap((s) => s.ids);
  const on = ids.filter((id) => picked.has(id)).length;
  const title = runnable ? group.name : `${UNAVAILABLE} (${group.sites.length})`;
  return (
    <div role="group" aria-labelledby={labelId} className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 text-sm">
        <button type="button" className="btn-icon w-6" aria-label={title} aria-expanded={shown} onClick={() => (filtering ? setOpenFiltered : setOpen)(!shown)}>
          {shown ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
        </button>
        {runnable && selectable ? (
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={on === ids.length} disabled={disabled}
              ref={(el) => { if (el) el.indeterminate = on > 0 && on < ids.length; }}
              onChange={(e) => onChange(ids, e.target.checked)} />
            <span id={labelId}>{title}</span>
          </label>
        ) : <span id={labelId} className="font-medium">{title}</span>}
        <span className="text-xs text-muted">
          {runnable ? `${group.sites.length} runnable${filtering ? ' matching' : ''} · ${fmt(group.count)} jobs (30 d)` : "sites with jobs that the scraper doesn't offer now"}
        </span>
      </div>
      {shown && (
        <table className="ml-8 w-[calc(100%-2rem)] text-sm">
          <thead className="text-xs text-muted">
            <tr><th className="py-1 text-left font-normal">Site</th><th className="py-1 pr-4 text-right font-normal">Jobs (30 d)</th><th className="py-1 text-left font-normal">Last run</th></tr>
          </thead>
          <tbody>
            {group.sites.map((s) => (
              <tr key={s.name} className="align-top">
                <td className="py-0.5 pr-2 break-all">
                  {runnable && selectable ? (
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={s.ids.every((id) => picked.has(id))} disabled={disabled}
                        onChange={(e) => onChange(s.ids, e.target.checked)} />
                      <span>{s.name}</span>
                    </label>
                  ) : s.name}
                </td>
                <td className="py-0.5 pr-4 text-right tabular-nums">{fmt(s.count)}</td>
                <td className="py-0.5 text-xs leading-5 break-words"><LastRun run={s.run} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Sites by group with 30-day job counts and last run; ticks (`selectable`) pick the scraper's own site ids. `filter` matches names. */
export default function SiteGroups({ groups, picked, onPicked, disabled, filter = '', selectable = true }: {
  groups: SiteGroup[]; picked: string[]; onPicked: (ids: string[]) => void; disabled: boolean; filter?: string; selectable?: boolean;
}) {
  const set = new Set(picked);
  const change = (ids: string[], on: boolean) => onPicked(on ? [...new Set([...picked, ...ids])] : picked.filter((id) => !ids.includes(id)));
  const q = filter.trim().toLowerCase();
  const shown = groups
    .map((g) => {
      if (!q) return g;
      const sites = g.sites.filter((s) => s.name.toLowerCase().includes(q));
      return { ...g, sites, count: sites.reduce((n, s) => n + s.count, 0) };
    })
    .filter((g) => g.sites.length);
  if (!shown.length) return <p className="text-sm text-muted">No sites match “{filter.trim()}”.</p>;
  return (
    <div className="space-y-3">
      {shown.map((g) => <Group key={g.name} group={g} picked={set} onChange={change} disabled={disabled} filtering={!!q} selectable={selectable} />)}
    </div>
  );
}
