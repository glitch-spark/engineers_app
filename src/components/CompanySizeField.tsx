import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import * as api from '../api/endpoints';
import { relativeTime } from '../lib/bidsWords';
import { parseUtc } from '../lib/jobScraperFilters';
import { SIZE_CHOICES, displaySize, normalizeSize } from '../lib/companySize';
import { useAsyncAction } from '../lib/useAsyncAction';
import Button from './Button';
import Spinner from './Spinner';

/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';
const UNREADABLE = 'Enter a number or a range, like 51-200 or 10001+';

/**
 * A company's size, typed or picked from the suggested bands, set by hand for every job at that company (the scraper's
 * size for it is replaced, and the scraper never overwrites it). Nothing is sent until "Save size" (or Enter): the size
 * applies to the whole company, so a half-typed number must not be saved.
 */
export default function CompanySizeField({ company, size, manual, blocked, onChanged, onDirty }: {
  company: string;
  /** The size now stored for the company (any text the scraper or a person wrote). */
  size: string | null;
  /** Set when a person's size is stored: who and when (UTC). */
  manual: api.SizeManual | null;
  /** Why the size can't be changed here (shown instead of the hint). */
  blocked?: string;
  onChanged: (result: api.CompanySizeResult) => void;
  /** Tells the panel whether there is an unsaved text (false again on unmount), so it can ask before leaving. */
  onDirty?: (dirty: boolean) => void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const box = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  // What the last save or undo returned: shown until the parent has read the job again, so the old size never flashes back.
  const [saved, setSaved] = useState<{ size: string | null; manual: api.SizeManual | null } | null>(null);
  const current = displaySize(saved ? saved.size : size);
  const shownManual = saved ? saved.manual : manual;
  const [draft, setDraft] = useState<string | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const value = draft ?? current;
  const dirty = draft !== null && (normalizeSize(draft) ?? draft.trim()) !== current;
  // The parent reading something new (another job, a saved size) ends the typing and the shown result.
  useEffect(() => { setDraft(null); setUnreadable(false); setSaved(null); }, [company, size, manual?.at]);
  useEffect(() => { onDirty?.(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const done = (r: api.CompanySizeResult) => {
    setSaved({ size: r.companySize, manual: r.sizeManual });
    setDraft(null);
    setUnreadable(false);
    refocus.current = true; // the box is disabled until the request settles: focus it then
    onChanged(r);
  };
  const save = useAsyncAction(() => api.setCompanySize(company, draft ?? ''), { error: 'Could not save the company size', onSuccess: done });
  const undo = useAsyncAction(() => api.setCompanySize(company, null), { error: 'Could not undo the company size', onSuccess: done });
  const busy = save.pending || undo.pending;
  useEffect(() => {
    if (!busy && refocus.current) { refocus.current = false; box.current?.focus(); }
  }, [busy]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || busy || blocked) return;
    if (normalizeSize(draft) === null) { setUnreadable(true); box.current?.focus(); return; }
    void save.run();
  };
  const cancel = () => { setDraft(null); setUnreadable(false); box.current?.focus(); };

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={id} className="form-label mb-1 block">Company size</label>
      <input
        ref={box} id={id} type="text" list={`${id}-bands`} className={`input h-10 ${unreadable ? 'border-red-500 dark:border-red-400' : ''}`}
        value={value} placeholder="Unknown" maxLength={60} autoComplete="off" spellCheck={false} disabled={!!blocked || busy}
        aria-invalid={unreadable || undefined} aria-describedby={unreadable ? `${hintId} ${errorId}` : hintId}
        onChange={(e) => { setDraft(e.target.value); setUnreadable(false); }}
      />
      <datalist id={`${id}-bands`}>
        {SIZE_CHOICES.map((c) => <option key={c.value} value={c.value} label={c.label} />)}
      </datalist>
      <p id={hintId} className="mt-1 text-xs text-muted">{blocked ?? 'Saved for every job at this company. A number or a range, like 51-200 or 630, or Cannot be verified.'}</p>
      {unreadable && <p id={errorId} role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">{UNREADABLE}</p>}
      {dirty && !blocked && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Button type="submit" variant="accent" size="sm" busy={save.pending} busyLabel="Saving…" disabled={busy}>Save size</Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={cancel}>Cancel</Button>
        </div>
      )}
      {shownManual && !dirty && (
        <p className="mt-1 text-xs text-muted">
          Set by {shownManual.by} · {relativeTime(parseUtc(shownManual.at).toISOString(), Date.now())}{' '}
          <button type="button" className={LINK_BTN} disabled={busy} aria-busy={undo.pending || undefined} onClick={() => void undo.run()}>
            {undo.pending ? <><Spinner size="xs" />Undoing…</> : 'Undo'}
          </button>
        </p>
      )}
      <span role="status" className="sr-only">{save.pending ? 'Saving the company size…' : undo.pending ? 'Undoing…' : ''}</span>
    </form>
  );
}
