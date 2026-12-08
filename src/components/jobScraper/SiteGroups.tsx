import { useId, useState } from 'react';
import { relativeTime } from '../../lib/bidsWords';
import { parseUtc } from '../../lib/jobScraperFilters';
import { OTHER, type SiteGroup, type SiteRow } from '../../lib/scraperSiteGroups';

const fmt = (n: number) => n.toLocaleString('en-US');

function LastRun({ run }: { run: SiteRow['run'] }) {
  if (!run) return <span className="text-muted">never</span>;
  const when = run.finishedAt ? relativeTime(parseUtc(run.finishedAt).toISOString(), Date.now()) : '';
  return run.status === 'failed'
    ? <span className="text-amber-700 dark:text-amber-400" title={run.error ?? 'failed'}>⚠ failed</span>
    : <span className="text-green-700 dark:text-green-400">✓ {when || 'done'}</span>;
}

function Group({ group, picked, onChange, disabled }: { group: SiteGroup; picked: Set<string>; onChange: (ids: string[], on: boolean) => void; disabled: boolean }) {
  const [open, setOpen] = useState(group.name !== OTHER);
  const labelId = useId();
  const ids = group.sites.flatMap((s) => s.ids);
  const on = ids.filter((id) => picked.has(id)).length;
  return (
    <div role="group" aria-labelledby={labelId} className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={!!ids.length && on === ids.length} disabled={disabled || !ids.length}
            ref={(el) => { if (el) el.indeterminate = on > 0 && on < ids.length; }}
            onChange={(e) => onChange(ids, e.target.checked)} />
          <span id={labelId}>{group.name}</span>
        </label>
        <span className="text-xs text-muted">{group.sites.length} sites · {fmt(group.count)} jobs (30 d)</span>
        <button type="button" className="link ml-auto text-xs" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open && (
        <ul className="grid gap-x-4 gap-y-1 pl-6 text-sm [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
          {group.sites.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center gap-x-2">
              <label className="flex min-w-0 flex-1 items-center gap-2" title={s.ids.length ? undefined : "The scraper doesn't list this site"}>
                <input type="checkbox" checked={!!s.ids.length && s.ids.every((id) => picked.has(id))} disabled={disabled || !s.ids.length}
                  onChange={(e) => onChange(s.ids, e.target.checked)} />
                <span className="truncate">{s.name}</span>
              </label>
              <span className="tabular-nums">{fmt(s.count)}</span>
              <span className="w-24 text-xs"><LastRun run={s.run} /></span>
              {s.run?.status === 'failed' && s.run.error && (
                // Visible (not only a tooltip): one clamped line that opens to the full reason.
                <details className="w-full pl-6 text-xs text-amber-700 dark:text-amber-400" title={s.run.error}>
                  <summary className="truncate cursor-pointer">{s.run.error}</summary>
                  <p className="break-words">{s.run.error}</p>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sites by group with 30-day job counts and last run; ticks pick the scraper's own site ids. */
export default function SiteGroups({ groups, picked, onPicked, disabled }: { groups: SiteGroup[]; picked: string[]; onPicked: (ids: string[]) => void; disabled: boolean }) {
  const set = new Set(picked);
  const change = (ids: string[], on: boolean) => onPicked(on ? [...new Set([...picked, ...ids])] : picked.filter((id) => !ids.includes(id)));
  return (
    <div className="space-y-3">
      {groups.map((g) => <Group key={g.name} group={g} picked={set} onChange={change} disabled={disabled} />)}
    </div>
  );
}
