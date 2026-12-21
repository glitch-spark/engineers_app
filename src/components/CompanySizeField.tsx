import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import * as api from '../api/endpoints';
import { relativeTime } from '../lib/bidsWords';
import { SIZE_BAND_LABEL, parseUtc } from '../lib/jobScraperFilters';
import { BAND_SIZE, UNVERIFIED_SIZE, exactSize, normalizeSize, sizeBandOf } from '../lib/companySize';
import { useAsyncAction } from '../lib/useAsyncAction';
import Button from './Button';
import Select from './Select';
import Spinner from './Spinner';

/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';
const UNREADABLE = 'Enter a number or a range, like 51-200 or 10001+';
/** The Size filter's choices, in its order. */
const BAND_OPTIONS = (Object.keys(SIZE_BAND_LABEL) as api.SizeBand[]).map((b) => ({ value: b, label: SIZE_BAND_LABEL[b] }));
const hasNumber = (band: api.SizeBand): band is keyof typeof BAND_SIZE => band in BAND_SIZE;

/**
 * A company's size, set by hand for every job at that company (the scraper's size for it is replaced, and the scraper
 * never overwrites it): a band from the Size filter's list, with an optional exact size that picks its band by itself
 * ("35-70" is ≤1k). A band alone is saved as its range; Unknown clears the size set by hand. Nothing is sent until
 * "Save size" (or Enter): the size applies to the whole company, so a half-typed number must not be saved.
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
  /** Tells the panel whether there is an unsaved change (false again on unmount), so it can ask before leaving. */
  onDirty?: (dirty: boolean) => void;
}) {
  const id = useId();
  const bandId = `${id}-band`;
  const exactId = `${id}-exact`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const bandBox = useRef<HTMLDivElement>(null);
  const exactBox = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  // What the last save or undo returned: shown until the parent has read the job again, so the old size never flashes back.
  const [saved, setSaved] = useState<{ size: string | null; manual: api.SizeManual | null } | null>(null);
  const stored = saved ? saved.size : size;
  const shownManual = saved ? saved.manual : manual;
  const [draftBand, setDraftBand] = useState<api.SizeBand | null>(null);
  const [draftExact, setDraftExact] = useState<string | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const band = draftBand ?? sizeBandOf(stored);
  const exact = draftExact ?? exactSize(stored);
  /** What Save sends: null clears the size set by hand. */
  const outgoing = band === 'unknown' ? null : band === 'unverified' ? UNVERIFIED_SIZE : exact.trim() || BAND_SIZE[band];
  const same = (a: string | null, b: string | null) => (a ? normalizeSize(a) ?? a.trim() : null) === (b ? normalizeSize(b) ?? b.trim() : null);
  const dirty = (draftBand !== null || draftExact !== null) && !same(outgoing, stored);
  // The parent reading something new (another job, a saved size) ends the editing and the shown result.
  useEffect(() => { setDraftBand(null); setDraftExact(null); setUnreadable(false); setSaved(null); }, [company, size, manual?.at]);
  useEffect(() => { onDirty?.(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const done = (r: api.CompanySizeResult) => {
    setSaved({ size: r.companySize, manual: r.sizeManual });
    setDraftBand(null);
    setDraftExact(null);
    setUnreadable(false);
    refocus.current = true; // the fields are disabled until the request settles: focus the band then
    onChanged(r);
  };
  const save = useAsyncAction(() => api.setCompanySize(company, outgoing), { error: 'Could not save the company size', onSuccess: done });
  const undo = useAsyncAction(() => api.setCompanySize(company, null), { error: 'Could not undo the company size', onSuccess: done });
  const busy = save.pending || undo.pending;
  const off = !!blocked || busy;
  useEffect(() => {
    if (!busy && refocus.current) { refocus.current = false; bandBox.current?.querySelector('select')?.focus(); }
  }, [busy]);

  const pickBand = (next: api.SizeBand) => {
    setDraftBand(next);
    setUnreadable(false);
    // Unknown and Cannot be verified have no number; a number that does not fit the new band goes too.
    if (!hasNumber(next) || (exact.trim() && sizeBandOf(exact) !== next)) setDraftExact('');
  };
  const typeExact = (text: string) => {
    setUnreadable(false);
    const typedBand = sizeBandOf(text);
    if (typedBand === 'unverified') { setDraftBand('unverified'); setDraftExact(''); return; }
    setDraftExact(text);
    if (typedBand !== 'unknown') setDraftBand(typedBand); // "35-70" is ≤1k: the band follows the number
    else if (text.trim() && !hasNumber(band)) setDraftBand('le1k'); // a number starts: leave Unknown, the band follows once it reads
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || busy || blocked) return;
    if (hasNumber(band) && exact.trim() && normalizeSize(exact) === null) { setUnreadable(true); exactBox.current?.focus(); return; }
    void save.run();
  };
  const cancel = () => { setDraftBand(null); setDraftExact(null); setUnreadable(false); bandBox.current?.querySelector('select')?.focus(); };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid grid-cols-2 gap-2">
        <div ref={bandBox}>
          <Select
            id={bandId} label="Company size" labelClassName="form-label mb-1 block" className="h-10"
            value={band} options={BAND_OPTIONS} onChange={(v) => pickBand(v as api.SizeBand)} disabled={off}
            ariaDescribedBy={hintId}
          />
        </div>
        <div>
          <label htmlFor={exactId} className="form-label mb-1 block">Exact size <span className="font-normal text-muted">(optional)</span></label>
          <input
            ref={exactBox} id={exactId} type="text" inputMode="text" enterKeyHint="done"
            className={`input h-10 ${unreadable ? 'border-red-500 dark:border-red-400' : ''}`}
            value={exact} placeholder="e.g. 35-70" maxLength={60} autoComplete="off" spellCheck={false} disabled={off}
            aria-invalid={unreadable || undefined} aria-describedby={unreadable ? `${hintId} ${errorId}` : hintId}
            onChange={(e) => typeExact(e.target.value)}
          />
        </div>
      </div>
      <p id={hintId} className="mt-1 text-xs text-muted">{blocked ?? 'Saved for every job at this company. A number or a range picks its band.'}</p>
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
