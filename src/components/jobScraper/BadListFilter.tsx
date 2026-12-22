import { useId, useRef, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { X } from 'lucide-react';
import { friendlyMessage, notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import Button from '../Button';
import { InlineError } from '../states';
import { Dropdown, ROW } from './DayFilters';

/** One entry of a team "bad" list: a site or a company name, ticked (`on`) when its jobs are hidden. */
export type BadItem = { name: string; on: boolean };

/** What differs between the bad lists: where they load and save, and their words. */
export type BadListKind = {
  /** SWR cache key of the list. */
  key: string;
  load: () => Promise<BadItem[]>;
  set: (name: string, on: boolean) => Promise<BadItem[]>;
  remove: (name: string) => Promise<BadItem[]>;
  /** "Bad sites": the dropdown's label. */
  label: string;
  /** One line under the label: what a ticked entry hides. */
  intro: string;
  /** "site": in "Add a site", "Add site", "Loading sites…". */
  noun: string;
  nouns: string;
  /** Shown when the box is empty or the server refuses the text. */
  ask: string;
  placeholder: string;
  inputMode: 'url' | 'text';
};

const n = (x: number) => x.toLocaleString('en-US');

/**
 * A team's shared "bad" list filter on To review (Bad sites, Bad companies): a ticked entry hides its jobs for everyone;
 * nothing is skipped or deleted. `counts`: how many of the day's jobs each entry hides under the current filters.
 * `onChanged` refreshes the day list after a change (the list's own URL does not change).
 * Adding is a native form (no custom Enter handler, so IME input is safe); a refused entry shows its reason on the box.
 */
export default function BadListFilter({ kind, counts, onChanged, locked }: {
  kind: BadListKind; counts?: Record<string, number>; onChanged: () => void;
  /** Read only, under this note: the ticked entries show, nothing can be added, removed or ticked (other steps' team filters). */
  locked?: string;
}) {
  const id = useId();
  const { data: items, error, isValidating, mutate } = useSWR(kind.key, kind.load);
  const [text, setText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [saving, setSaving] = useState(0); // changes sent and not answered yet
  const input = useRef<HTMLInputElement>(null);
  // Changes go to the server one after another, so the last answer holds all of them (a quick second tick is never
  // dropped and an older answer never overwrites a newer one). Ticks and removals show at once; a failure reloads.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const open = useRef(0);
  function send(act: () => Promise<BadItem[]>) {
    open.current += 1;
    setSaving(open.current);
    const p = queue.current.then(act);
    queue.current = p.then(
      // only the last answer is shown: an earlier one would undo ticks made since (they are still on their way)
      (r) => { if (open.current === 1) void mutate(r, { revalidate: false }); onChanged(); },
      () => undefined,
    ).finally(() => { open.current -= 1; setSaving(open.current); });
    return p;
  }
  function change(act: () => Promise<BadItem[]>, edit: (list: BadItem[]) => BadItem[]) {
    void mutate((d) => (d ? edit(d) : d), { revalidate: false });
    send(act).catch((e) => { notify.error(e, `Couldn’t save the ${kind.label.toLowerCase()}`); void mutate(); });
  }
  const add = useAsyncAction((name: string) => send(() => kind.set(name, true)), {
    error: false,
    onSuccess: () => { setText(''); setAddError(null); input.current?.focus(); },
    onError: (e) => { setAddError(friendlyMessage(e, kind.ask)); input.current?.focus(); },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) { setAddError(kind.ask); input.current?.focus(); return; }
    void add.run(text.trim());
  }

  const on = items?.filter((s) => s.on) ?? [];
  const hidden = counts ? on.reduce((t, s) => t + (counts[s.name] ?? 0), 0) : undefined;
  const value = items ? `${on.length} on` : error ? 'Couldn’t load' : '…';
  const errorId = `${id}-add-error`;
  const lower = kind.label.toLowerCase();

  if (locked) {
    return (
      <Dropdown label={kind.label} value={value} locked={locked}>
        <ul className="max-h-64 w-64 space-y-0.5 overflow-y-auto overscroll-contain">
          {(items ?? []).map((s) => (
            <li key={s.name}><label className={ROW}><input type="checkbox" checked={s.on} readOnly /><span className="truncate">{s.name}</span></label></li>
          ))}
        </ul>
      </Dropdown>
    );
  }
  return (
    <Dropdown label={kind.label} value={value}>
      <div className="w-72 space-y-2">
        <p className="px-2 text-xs text-muted">{kind.intro}</p>
        {!items && error && (
          <InlineError className="px-2" title={`Couldn’t load ${lower}`} error={error} onRetry={() => void mutate()} retrying={isValidating} />
        )}
        {!items && !error && <p role="status" className="px-2 text-sm text-muted">Loading {kind.nouns}…</p>}
        {items && items.length === 0 && <p className="px-2 text-sm text-muted">No {lower} yet. Add one below.</p>}
        {items && items.length > 0 && (
          <ul className="max-h-64 space-y-0.5 overflow-y-auto overscroll-contain">
            {items.map((s) => (
              <li key={s.name} className="flex items-center gap-1">
                <label className={`${ROW} min-w-0 flex-1`}>
                  <input type="checkbox" checked={s.on}
                    onChange={(e) => { const yes = e.target.checked;
                      change(() => kind.set(s.name, yes), (l) => l.map((x) => (x.name === s.name ? { ...x, on: yes } : x))); }} />
                  <span className="truncate">{s.name}</span>
                  {counts && <span className="ml-auto text-muted">{n(counts[s.name] ?? 0)}</span>}
                </label>
                <button type="button" className="btn-icon shrink-0 p-1" aria-label={`Remove ${s.name}`} title={`Remove ${s.name}`}
                  onClick={() => { change(() => kind.remove(s.name), (l) => l.filter((x) => x.name !== s.name)); input.current?.focus(); }}>
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p role="status" className="px-2 text-xs text-muted">
          {saving > 0 ? 'Saving…' : hidden !== undefined ? `${n(hidden)} ${hidden === 1 ? 'job' : 'jobs'} hidden` : ''}
        </p>
        <form noValidate onSubmit={submit} className="space-y-1 border-t border-zinc-200 px-2 pt-2 dark:border-zinc-700">
          <label htmlFor={`${id}-add`} className="block text-xs font-medium">Add a {kind.noun}</label>
          <div className="flex gap-2">
            <input ref={input} id={`${id}-add`} type="text" inputMode={kind.inputMode} autoComplete="off" spellCheck={false}
              autoCorrect="off" autoCapitalize="none" enterKeyHint="done"
              className="input min-w-0 flex-1 text-sm" placeholder={kind.placeholder} maxLength={2000} value={text}
              aria-invalid={addError ? 'true' : 'false'} aria-describedby={addError ? errorId : undefined}
              onChange={(e) => { setText(e.target.value); if (addError) setAddError(null); }} />
            <Button type="submit" variant="outline" size="sm" busy={add.pending} busyLabel="Adding…">Add {kind.noun}</Button>
          </div>
          {addError && <p id={errorId} role="alert" className="text-xs text-red-700 dark:text-red-400">{addError}</p>}
        </form>
      </div>
    </Dropdown>
  );
}
