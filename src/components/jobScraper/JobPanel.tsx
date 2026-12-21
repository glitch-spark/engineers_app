import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import useSWRImmutable from 'swr/immutable';
import { ChevronRight, ExternalLink, X } from 'lucide-react';
import * as api from '../../api/endpoints';
import { relativeTime } from '../../lib/bidsWords';
import { parseUtc } from '../../lib/jobScraperFilters';
import { friendlyMessage, notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import Button from '../Button';
import Spinner from '../Spinner';
import { SkeletonText } from '../LoadingSpinner';
import { ErrorState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import CompanyLine, { ManualTag } from '../jobs/CompanyLine';
import CompanySizeField from '../CompanySizeField';
import { DECIDED, jobFit, jobWarning, postedAge } from './reviewFacts';

type Field = api.JobEditField;
const FIELDS: { key: Field; label: string; kind?: 'date' | 'area' }[] = [
  { key: 'company', label: 'Company' }, { key: 'title', label: 'Title' }, { key: 'location', label: 'Location' },
  { key: 'postedAt', label: 'Posted date', kind: 'date' }, { key: 'url', label: 'Link' }, { key: 'description', label: 'Description', kind: 'area' },
];
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
const plural = (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`;
const read = (j: api.ScrapedJobDetail, f: Field) => (f === 'postedAt' ? (j.postedAt ?? '').slice(0, 10) : j[f] ?? '');
/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';
/** The description grows with its text by itself where the browser can (field-sizing); elsewhere a small effect does it. */
const FIELD_SIZING = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

/** Where the panel goes next. Plain J/K stay put at the ends; after a review the job leaves the list, so go to the next row, else the previous, else close. */
export function stepJob(ids: string[], openId: string | null, delta: 1 | -1, leaving = false): string | null {
  const i = openId ? ids.indexOf(openId) : -1;
  if (i < 0) return null;
  if (leaving) return ids[i + 1] ?? ids[i - 1] ?? null;
  return ids[i + delta] ?? openId;
}

type FinalAction = 'approve' | 'back' | 'skip';

/**
 * Side panel to review one scraped job and fix wrong scraped data, always in the edit form. Keys: J/K move, A approve, S skip, Esc close.
 * On the Approved step (`step="approved"`) a manager (`canDecide`) edits the job and moves it to To tailor, sends it back
 * or skips it (A move, S skip); anyone else reads it with the fields locked and no decisions.
 * One request at a time (`busy` names it): the pressed button spins with an "…ing" label, a second press does nothing.
 */
export default function JobPanel({ id, onClose, onMove, onAdvance, onChanged, onReviewed, onDirty, when = 'today', step = 'review', canDecide = false }: {
  id: string; onClose: () => void; onMove: (delta: 1 | -1) => void; onAdvance: () => void; onChanged: () => void;
  /** Which list opened the job: To review (Approve / Skip) or the Approved step (a manager's final check). */
  step?: 'review' | 'approved';
  /** On the Approved step: the person may edit the job and decide it (a review lead). */
  canDecide?: boolean;
  /** Wording for "from <site> ...": the day review says "today", the all-jobs list "that day". */
  when?: string;
  /** Called after a review lands, before `onChanged`. */
  onReviewed?: (id: string, status: api.ReviewStatus) => void;
  /** Tells the parent whether there are unsaved edits (false again on unmount), so it can ask before switching jobs. */
  onDirty?: (dirty: boolean) => void;
}) {
  const { data: job, error, mutate, isValidating } = useSWR(['job-scraper-job', id] as const, () => api.getScrapedJob(id));
  // No stored description → read the posting page once for the opened job; the job detail gets the text.
  const desc = useSWRImmutable(
    job && !job.description ? ['job-scraper-description', id] as const : null,
    () => api.fetchScrapedJobDescription(id),
    { shouldRetryOnError: false, onSuccess: (d) => { if (d.description) void mutate((j) => j && { ...j, description: d.description }, false); } },
  );
  // Typed values only (field -> text); untouched fields follow the job (so a fetched description fills in).
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [confirm, discardDialog] = useConfirmDialog();
  const [saveError, setSaveError] = useState('');
  // 'approved' | 'skipped' | 'new' | 'save' | 'fix' | `undo:<field>`: the running request.
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>) {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try { await fn(); } catch (e) { notify.error(e); } finally { busyRef.current = null; setBusy(null); }
  }
  // `form` holds only fields that differ from what the user started editing from (`base`); a field typed back to its baseline is dropped.
  const base = useRef<Record<string, string>>({});
  const reset = () => { base.current = {}; setForm(null); };
  const dirty = !!form && Object.keys(form).length > 0;
  // An unsaved company-size pick (it has its own Save) counts for the discard guard, not for this form's Save bar.
  const [sizeDirty, setSizeDirty] = useState(false);
  const anyDirty = dirty || sizeDirty;
  const change = (key: Field, v: string) => {
    base.current[key] ??= val(key);
    const next = { ...form };
    if (v === base.current[key]) { delete next[key]; delete base.current[key]; } else next[key] = v;
    setForm(next);
  };
  const val = (f: Field) => form?.[f] ?? (job ? read(job, f) : '');
  /** Run `fn`, but ask first when there are unsaved edits. */
  const guard = (fn: () => void) => {
    if (!anyDirty) return fn();
    void confirm({ title: 'Discard changes?', body: 'You have unsaved edits to this job.', confirmLabel: 'Discard', tone: 'danger' })
      .then((discard) => { if (discard) { reset(); setSaveError(''); fn(); } });
  };
  /** Saves the typed changes; false when the save failed (the error is shown in the panel). */
  async function persist(): Promise<boolean> {
    if (!job || !form) return true;
    const changes: Record<string, string | null> = {};
    for (const f of FIELDS) if (form[f.key] !== undefined) changes[f.key] = f.key === 'postedAt' && !form[f.key] ? null : form[f.key];
    if (!Object.keys(changes).length) { reset(); return true; }
    try {
      await mutate(await api.updateScrapedJob(job.id, changes), false);
      reset();
      setSaveError('');
      onChanged();
      return true;
    } catch (e) {
      setSaveError(friendlyMessage(e, "Couldn't save the changes"));
      return false;
    }
  }
  const save = () => run('save', persist);
  const waiting = step === 'approved';
  const locked = waiting && !canDecide;
  /** Before a decision: unsaved edits are saved first (false when that fails: the error shows and nothing is decided). */
  async function settle(): Promise<boolean> {
    // A typed company size is not saved by a decision (that would be a company-wide write as a side effect): ask.
    if (sizeDirty && !(await confirm({ title: 'Discard the company size?', body: 'You typed a company size but did not save it.', confirmLabel: 'Discard', tone: 'danger' }))) return false;
    return !dirty || persist();
  }
  const review = (status: api.ReviewStatus, advance = true) => job && run(status, async () => {
    if ((sizeDirty || dirty) && !(await settle())) return; // nothing unsaved: the request goes at once
    const r = await api.reviewDayJobs(job.day, { status, ids: [job.id] });
    await mutate();
    onReviewed?.(job.id, r?.status ?? status); // a reviewer's Approve is stored "proposed" (waits for the final check)
    onChanged();
    if (advance) onAdvance();
  });
  // The Approved step's final check (managers): To tailor, back to To review, or skipped; the job leaves the list.
  const decide = (action: FinalAction) => job && canDecide && run(`final:${action}`, async () => {
    if ((sizeDirty || dirty) && !(await settle())) return; // nothing unsaved: the request goes at once
    await api.finalReview(job.day, { action, ids: [job.id] });
    await mutate();
    onChanged();
    onAdvance();
  });
  const undo = (f: Field) => job && run(`undo:${f}`, async () => { await mutate(await api.undoScrapedJobEdit(job.id, f), false); onChanged(); });
  const fixCompany = () => job?.companyKey && fixing?.trim() && run('fix', async () => {
    const r = await api.setDayCompany(job.day, { from: job.companyKey!, site: job.site, company: fixing.trim() });
    notify.success(`${r.updated} ${r.updated === 1 ? 'job' : 'jobs'} updated`);
    setFixing(null);
    await mutate();
    onChanged();
  });

  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { onDirty?.(anyDirty); }, [anyDirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Panel width decides one or two columns (the viewport doesn't know how wide the panel is).
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(grid);
    return () => ro.disconnect();
  }, [grid]);
  // Description grows with its text up to ~60% of the window, then scrolls inside (field-sizing does it where supported).
  useEffect(() => {
    const t = area.current;
    if (!t || FIELD_SIZING) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, window.innerHeight * 0.6)}px`;
  }, [form?.description, job?.description, !!job, width]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.key === 'Escape' && typing(e.target)) { (e.target as HTMLElement).blur(); e.preventDefault(); return; }
    if (e.repeat || typing(e.target) || document.querySelector('[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey || busyRef.current || !job) return;
    const k = e.key.toLowerCase();
    if (k === 'j') guard(() => onMove(1));
    else if (k === 'k') guard(() => onMove(-1));
    else if (k === 'a' && waiting) { if (canDecide) void decide('approve'); }
    else if (k === 's' && waiting) { if (canDecide) void decide('skip'); }
    else if (k === 'a') void review('approved');
    else if (k === 's') void review('skipped');
    else if (k === 'escape') guard(onClose);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const status = job?.review ?? 'new';
  if (!job) {
    return (
      <aside aria-label="Job details" className="panel p-5 text-sm">
        {error
          ? <ErrorState compact title="Couldn't load this job" error={error} onRetry={() => void mutate()} retrying={isValidating} />
          : <div className="space-y-4"><span role="status" className="sr-only">Loading the job…</span><SkeletonText lines={2} /><SkeletonText lines={6} /></div>}
      </aside>
    );
  }

  const editNote = (key: Field, label: string, named = false) => {
    const edit = job.edits[key];
    const undoing = busy === `undo:${key}`;
    return edit && (
      <div key={key} className="text-xs text-muted">
        {named && `${label} `}edited by {edit.by} · {relativeTime(parseUtc(edit.at).toISOString(), Date.now())}{' '}
        {!locked && <button type="button" className={LINK_BTN} disabled={!!busy || dirty} aria-busy={undoing || undefined} aria-label={`Undo ${label}`} onClick={() => void undo(key)}>
          {undoing ? <><Spinner size="xs" />Undoing…</> : 'Undo'}
        </button>}
      </div>
    );
  };
  const fixCompanyBlock = !locked && job.suspectCompany && job.companyKey && (
    fixing === null ? (
      <Button variant="outline" size="sm" className="self-start" onClick={() => setFixing('')}>
        Fix company for all {plural(job.sameCompanyToday)} from {job.site} {when}
      </Button>
    ) : (
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void fixCompany(); }}>
        <label className="flex-1">
          <span className="form-label mb-1 block">New company name</span>
          <input className="input w-full" value={fixing} onChange={(e) => setFixing(e.target.value)} maxLength={200} autoComplete="off" />
        </label>
        <Button type="submit" busy={busy === 'fix'} busyLabel="Applying…" disabled={!!busy || !fixing.trim()}>Apply</Button>
      </form>
    )
  );
  // Jobs page: why the Description field is empty (loading / closed posting / failed load + Retry), the reason in words.
  const failReason = (desc.data?.reason ?? (desc.error ? friendlyMessage(desc.error, '') : '')).replace(/\s*\(?HTTP \d{3}\)?/gi, '').trim();
  const descState = !job.description && (
    desc.isValidating ? <p role="status" className="mt-1 flex items-center gap-1.5 text-sm text-muted"><Spinner size="xs" className="text-sky-600 dark:text-sky-400" />Loading description…</p>
    : desc.data?.status === 'closed' ? <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">This job looks closed: {(desc.data.reason ?? '').replace(/\s*\(?HTTP \d{3}\)?/gi, '').trim()}</p>
    : (desc.data?.status === 'failed' || desc.error) ? (
      <p className="mt-1 break-words text-sm text-muted">
        Couldn't load the description{failReason ? ` (${failReason})` : ''} · <a className="link" href={safeHref(job.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
        {' · '}<button type="button" className="link" onClick={() => void desc.mutate()}>Retry</button>
      </p>
    ) : null
  );
  // The form: the field's own (accessible) border, paired fields, changed fields marked in sky.
  const jobsField = (key: Field, label: string, cls = '') => {
    const fid = `job-panel-${key}`;
    const kind = FIELDS.find((f) => f.key === key)?.kind;
    const changed = form?.[key] !== undefined;
    const style = `input read-only:bg-zinc-50 read-only:text-body dark:read-only:bg-zinc-900 ${changed ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-300 dark:border-sky-400 dark:bg-sky-950/30 dark:ring-sky-800' : ''}`;
    const set = (e: { target: { value: string } }) => change(key, e.target.value);
    return (
      <div key={key} className={cls}>
        <label htmlFor={fid} className="form-label mb-1 block">{label}</label>
        {kind === 'area'
          ? <textarea ref={area} id={fid} className={`${style} min-h-40 max-h-[60dvh] resize-none [field-sizing:content]`} maxLength={20000} value={val(key)} onChange={set} readOnly={locked} />
          : key === 'url' ? (
            <div className="flex gap-2">
              <input id={fid} type="url" inputMode="url" autoComplete="off" spellCheck={false} className={`${style} h-10 min-w-0 flex-1`} value={val(key)} onChange={set} readOnly={locked} />
              <a aria-label="Open posting" className="btn-outline h-10 shrink-0 gap-1 text-sm" href={safeHref(job.url)} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" aria-hidden />Open
              </a>
            </div>
          ) : <input id={fid} type={kind === 'date' ? 'date' : 'text'} className={`${style} h-10`} value={val(key)} onChange={set} readOnly={locked} />}
        {key === 'description' && descState}
        {editNote(key, label)}
      </div>
    );
  };
  const jobsForm = (
    <div ref={setGrid} className={`grid gap-3 ${width >= 480 ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {jobsField('company', 'Company')}
      {jobsField('location', 'Location')}
      <CompanySizeField
        key="company-size" company={job.company} size={job.companySize} manual={job.sizeManual ?? null}
        blocked={locked ? 'Only a manager can change this' : job.suspectCompany ? 'Fix the company first' : form?.company !== undefined ? 'Save the company change first' : undefined}
        onChanged={() => { void mutate(); onChanged(); }} onDirty={setSizeDirty}
      />
      {jobsField('postedAt', 'Posted date')}
      {jobsField('title', 'Title', 'col-span-full')}
      {jobsField('url', 'Link', 'col-span-full')}
      {jobsField('description', 'Description', 'col-span-full')}
    </div>
  );
  const saveAlert = saveError && <p role="alert" className="break-words text-red-700 dark:text-red-400">{saveError}</p>;

  const warning = jobWarning(job);
  const age = postedAge(job.postedAt);
  return (
    <aside aria-label="Job details" className="panel flex flex-col gap-3.5 p-5 text-sm">
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-red-700 dark:text-red-400">
          Couldn't refresh this job.
          <button type="button" className={LINK_BTN} disabled={isValidating} onClick={() => void mutate()}>Retry</button>
        </p>
      )}
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <h2 className="break-words text-lg font-bold leading-snug text-strong">{job.title || '(no title)'}{job.manual && <ManualTag />}</h2>
          <button type="button" className="btn-icon" onClick={() => guard(onClose)} aria-label="Close panel" title="Close panel"><X className="h-4 w-4" aria-hidden /></button>
        </div>
        <div className="text-body"><CompanyLine company={job.company} location={job.location} employerHidden={job.employerHidden} /></div>
        <div className="text-sm text-muted">
          {[jobFit(job), age && `posted ${age} ago`].filter(Boolean).join(' · ')}
        </div>
        {waiting && job.proposedBy && (
          <div className="text-sm text-muted">
            Approved by {job.proposedBy}{job.proposedAt && ` · ${relativeTime(parseUtc(job.proposedAt).toISOString(), Date.now())}`}
          </div>
        )}
      </div>
      {warning && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{warning}</div>}
      {fixCompanyBlock}
      {jobsForm}
      {saveAlert}
      <div aria-live="polite">{dirty && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Unsaved changes</span>
          <Button variant="accent" size="sm" busy={busy === 'save'} busyLabel="Saving…" disabled={!!busy} onClick={() => void save()}>Save</Button>
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => { reset(); setSaveError(''); }}>Cancel</Button>
        </div>
      )}</div>
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        {waiting ? (status === 'new' ? <span className="font-semibold text-muted">Sent back to To review</span>
          : status !== 'proposed' ? <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
          : canDecide ? (
            <>
              <Button variant="success" className="flex-1" busy={busy === 'final:approve'} busyLabel="Moving…" disabled={!!busy} onClick={() => void decide('approve')}>Move to To tailor</Button>
              <Button variant="outline" busy={busy === 'final:back'} busyLabel="Sending back…" disabled={!!busy} onClick={() => void decide('back')}>Send back</Button>
              <Button variant="outline" busy={busy === 'final:skip'} busyLabel="Skipping…" disabled={!!busy} onClick={() => void decide('skip')}>Skip</Button>
            </>
          ) : <span className="text-muted">Waiting for a manager&apos;s check</span>
        ) : status === 'new' ? (
          <>
            <Button variant="success" className="flex-1" busy={busy === 'approved'} busyLabel="Approving…" disabled={!!busy} onClick={() => void review('approved')}>Approve</Button>
            <Button variant="outline" busy={busy === 'skipped'} busyLabel="Skipping…" disabled={!!busy} onClick={() => void review('skipped')}>Skip</Button>
          </>
        ) : (
          <>
            <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
            <button type="button" className={`${LINK_BTN} font-semibold`} disabled={!!busy} aria-busy={busy === 'new' || undefined} onClick={() => void review('new', false)}>
              {busy === 'new' ? <><Spinner size="xs" />Undoing…</> : 'Undo'}
            </button>
          </>
        )}
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => guard(() => onMove(1))}>
          Next<ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <p className="text-xs text-muted">
        Keys: {waiting ? (canDecide ? 'A move to To tailor · S skip · ' : '') : 'A approve · S skip · '}J/K next/previous
      </p>
      {discardDialog}
    </aside>
  );
}
