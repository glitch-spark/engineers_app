import { useId, useRef, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { X } from 'lucide-react';
import * as api from '../../api/endpoints';
import { friendlyMessage } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import Button from '../Button';
import { InlineError } from '../states';
import { Dropdown, ROW } from './DayFilters';

const KEY = 'job-scraper-bad-sites';
const ASK = 'Enter a site like dice.com';
const n = (x: number) => x.toLocaleString('en-US');

/**
 * To review's "Bad sites" filter: the team's shared list of job sites whose links are hidden (a ticked site hides its
 * jobs for everyone; nothing is skipped or deleted). `counts`: how many of the day's jobs each site hides under the
 * current filters. `onChanged` refreshes the day list after a change (the list's own URL does not change).
 * Adding is a native form (no custom Enter handler, so IME input is safe); a refused site shows its reason on the box.
 */
export default function BadSitesFilter({ counts, onChanged }: { counts?: Record<string, number>; onChanged: () => void }) {
  const id = useId();
  const { data, error, isValidating, mutate } = useSWR(KEY, api.getBadSites);
  const sites = data?.sites;
  const [text, setText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null); // the site whose tick or removal is being saved
  const input = useRef<HTMLInputElement>(null);

  const saved = (r: { sites: api.BadSite[] }) => { void mutate(r, { revalidate: false }); onChanged(); };
  const change = useAsyncAction(async (site: string, act: () => Promise<{ sites: api.BadSite[] }>) => {
    setSaving(site);
    try { saved(await act()); } finally { setSaving(null); }
  }, { error: 'Couldn’t save the bad sites' });
  const add = useAsyncAction((site: string) => api.setBadSite(site, true), {
    error: false,
    onSuccess: (r) => { saved(r); setText(''); setAddError(null); },
    onError: (e) => { setAddError(friendlyMessage(e, ASK)); input.current?.focus(); },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) { setAddError(ASK); input.current?.focus(); return; }
    void add.run(text.trim());
  }

  const on = sites?.filter((s) => s.on) ?? [];
  const hidden = counts ? on.reduce((t, s) => t + (counts[s.site] ?? 0), 0) : undefined;
  const value = sites ? `${on.length} on` : error ? 'Couldn’t load' : '…';
  const errorId = `${id}-add-error`;

  return (
    <Dropdown label="Bad sites" value={value}>
      <div className="w-72 space-y-2">
        <p className="px-2 text-xs text-muted">Jobs whose link is on a ticked site are hidden for the whole team.</p>
        {!sites && error && (
          <InlineError className="px-2" title="Couldn’t load bad sites" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        )}
        {!sites && !error && <p role="status" className="px-2 text-sm text-muted">Loading sites…</p>}
        {sites && sites.length === 0 && <p className="px-2 text-sm text-muted">No bad sites yet. Add one below.</p>}
        {sites && sites.length > 0 && (
          <ul className="max-h-64 space-y-0.5 overflow-y-auto overscroll-contain">
            {sites.map((s) => (
              <li key={s.site} className="flex items-center gap-1">
                <label className={`${ROW} min-w-0 flex-1`}>
                  <input type="checkbox" checked={s.on} disabled={saving === s.site}
                    onChange={(e) => { const yes = e.target.checked; void change.run(s.site, () => api.setBadSite(s.site, yes)); }} />
                  <span className="truncate">{s.site}</span>
                  {counts && <span className="ml-auto text-muted">{n(counts[s.site] ?? 0)}</span>}
                </label>
                <button type="button" className="btn-icon shrink-0 p-1" aria-label={`Remove ${s.site}`} title={`Remove ${s.site}`}
                  disabled={saving === s.site}
                  onClick={() => void change.run(s.site, () => api.removeBadSite(s.site)).then(() => input.current?.focus())}>
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {hidden !== undefined && <p className="px-2 text-xs text-muted">{n(hidden)} {hidden === 1 ? 'job' : 'jobs'} hidden</p>}
        <form noValidate onSubmit={submit} className="space-y-1 border-t border-zinc-200 px-2 pt-2 dark:border-zinc-700">
          <label htmlFor={`${id}-add`} className="block text-xs font-medium">Add a site</label>
          <div className="flex gap-2">
            <input ref={input} id={`${id}-add`} type="text" inputMode="url" autoComplete="off" spellCheck={false}
              className="input min-w-0 flex-1 text-sm" placeholder="dice.com or a job link" maxLength={2000} value={text}
              aria-invalid={addError ? 'true' : 'false'} aria-describedby={addError ? errorId : undefined}
              onChange={(e) => { setText(e.target.value); if (addError) setAddError(null); }} />
            <Button type="submit" variant="outline" size="sm" busy={add.pending} busyLabel="Adding…">Add site</Button>
          </div>
          {addError && <p id={errorId} role="alert" className="text-xs text-red-700 dark:text-red-400">{addError}</p>}
        </form>
      </div>
    </Dropdown>
  );
}
