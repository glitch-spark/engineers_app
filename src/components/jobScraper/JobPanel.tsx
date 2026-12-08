import { useEffect, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import useSWRImmutable from 'swr/immutable';
import * as api from '../../api/endpoints';
import { relativeTime } from '../../lib/bidsWords';
import { parseUtc } from '../../lib/jobScraperFilters';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import LoadingSpinner from '../LoadingSpinner';
import { DECIDED, jobFit, jobWarning, postedAge } from './reviewFacts';

type Field = api.JobEditField;
const FIELDS: { key: Field; label: string; kind?: 'date' | 'area' }[] = [
  { key: 'company', label: 'Company' }, { key: 'title', label: 'Title' }, { key: 'location', label: 'Location' },
  { key: 'postedAt', label: 'Posted date', kind: 'date' }, { key: 'url', label: 'Link' }, { key: 'description', label: 'Description', kind: 'area' },
];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
const plural = (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`;
const read = (j: api.ScrapedJobDetail, f: Field) => (f === 'postedAt' ? (j.postedAt ?? '').slice(0, 10) : j[f] ?? '');

/** Where the panel goes next. Plain J/K stay put at the ends; after a review the job leaves the list, so go to the next row, else the previous, else close. */
export function stepJob(ids: string[], openId: string | null, delta: 1 | -1, leaving = false): string | null {
  const i = openId ? ids.indexOf(openId) : -1;
  if (i < 0) return null;
  if (leaving) return ids[i + 1] ?? ids[i - 1] ?? null;
  return ids[i + delta] ?? openId;
}

/** Side panel to review one scraped job and fix wrong scraped data. Keys: J/K move, A approve, S skip, E edit, Esc close. */
export default function JobPanel({ id, onClose, onMove, onAdvance, onChanged, onReviewed, when = 'today', variant = 'scraper' }: {
  id: string; onClose: () => void; onMove: (delta: 1 | -1) => void; onAdvance: () => void; onChanged: () => void;
  /** Wording for "from <site> ...": the day page says "today", the all-jobs list "that day". */
  when?: string;
  /** `jobs`: the Jobs page layout (heading, warning, description first, big Approve); the edit form is shared. */
  variant?: 'scraper' | 'jobs';
  /** Called after a review lands, before `onChanged`. */
  onReviewed?: (id: string, status: api.ReviewStatus) => void;
}) {
  const { data: job, error, mutate } = useSWR(['job-scraper-job', id] as const, () => api.getScrapedJob(id));
  // Jobs page: no stored description → read the posting page once for the opened job; the job detail gets the text.
  const desc = useSWRImmutable(
    variant === 'jobs' && job && !job.description ? ['job-scraper-description', id] as const : null,
    () => api.fetchScrapedJobDescription(id),
    { shouldRetryOnError: false, onSuccess: (d) => { if (d.description) void mutate((j) => j && { ...j, description: d.description }, false); } },
  );
  const [form, setForm] = useState<Record<string, string> | null>(null); // non-null = edit mode
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); } catch (e) { notify.error(e); } finally { setBusy(false); }
  }
  const review = (status: api.ReviewStatus, advance = true) => job && run(async () => {
    await api.reviewDayJobs(job.day, { status, ids: [job.id] });
    await mutate();
    onReviewed?.(job.id, status);
    onChanged();
    if (advance) onAdvance();
  });
  const startEdit = () => job && setForm(Object.fromEntries(FIELDS.map((f) => [f.key, read(job, f.key)])));
  async function save() {
    if (!job || !form) return;
    const changes: Record<string, string | null> = {};
    for (const f of FIELDS) if (form[f.key] !== read(job, f.key)) changes[f.key] = f.key === 'postedAt' && !form[f.key] ? null : form[f.key];
    if (!Object.keys(changes).length) return setForm(null);
    setBusy(true);
    try {
      await mutate(await api.updateScrapedJob(job.id, changes), false);
      setForm(null);
      setSaveError('');
      onChanged();
    } catch (e) {
      setSaveError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  const undo = (f: Field) => job && run(async () => { await mutate(await api.undoScrapedJobEdit(job.id, f), false); onChanged(); });
  const fixCompany = () => job?.companyKey && fixing?.trim() && run(async () => {
    const r = await api.setDayCompany(job.day, { from: job.companyKey!, site: job.site, company: fixing.trim() });
    notify.success(`${r.updated} ${r.updated === 1 ? 'job' : 'jobs'} updated`);
    setFixing(null);
    await mutate();
    onChanged();
  });

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.repeat || typing(e.target) || document.querySelector('[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey || busy || !job) return;
    const k = e.key.toLowerCase();
    if (form) {
      if (k !== 'escape') return;
      setForm(null);
      setSaveError('');
      e.preventDefault();
      return;
    }
    if (k === 'j') onMove(1);
    else if (k === 'k') onMove(-1);
    else if (k === 'a') void review('approved');
    else if (k === 's') void review('skipped');
    else if (k === 'e') startEdit();
    else if (k === 'escape') onClose();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const status = job?.review ?? 'new';
  const loading = <>
    {error && <p role="alert" className="text-red-700 dark:text-red-400">Couldn't load this job: {errText(error)}</p>}
    {!job && !error && <LoadingSpinner text="Loading..." />}
  </>;
  const scraper = (body?: ReactNode) => (
    <aside aria-label="Job review" className="w-full shrink-0 space-y-3 rounded border border-black/10 p-3 text-sm dark:border-white/10 lg:w-96">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Review job</span>
        <button type="button" className="btn" onClick={onClose} aria-label="Close panel">Close</button>
      </div>
      {loading}
      {body}
    </aside>
  );
  if (!job) return variant === 'jobs' ? <aside aria-label="Job details" className="panel p-5 text-sm">{loading}</aside> : scraper();

  const editNote = (key: Field, label: string, named = false) => {
    const edit = job.edits[key];
    return edit && (
      <div key={key} className="text-xs text-muted">
        {named && `${label} `}edited by {edit.by} · {relativeTime(parseUtc(edit.at).toISOString(), Date.now())}{' '}
        <button type="button" className="link" disabled={busy || !!form} aria-label={`Undo ${label}`} onClick={() => void undo(key)}>Undo</button>
      </div>
    );
  };
  const fixCompanyBlock = job.suspectCompany && job.companyKey && (
    fixing === null ? (
      <button type="button" className="btn" onClick={() => setFixing('')}>
        Fix company for all {plural(job.sameCompanyToday)} from {job.site} {when}
      </button>
    ) : (
      <div className="flex items-end gap-2">
        <label className="flex-1">New company name
          <input className="input w-full" value={fixing} onChange={(e) => setFixing(e.target.value)} maxLength={200} />
        </label>
        <button type="button" className="btn btn-primary" disabled={busy || !fixing.trim()} onClick={() => void fixCompany()}>Apply</button>
      </div>
    )
  );
  const fields = (
    <dl className="space-y-2">
      {FIELDS.map(({ key, label, kind }) => {
        const fid = `job-panel-${key}`;
        return (
          <div key={key}>
            {form ? (
              <label htmlFor={fid} className="block text-xs text-muted">{label}</label>
            ) : (
              <dt className="text-xs text-muted">{label}</dt>
            )}
            {form ? (
              kind === 'area'
                ? <textarea id={fid} className="input w-full" rows={8} maxLength={20000} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
                : <input id={fid} type={kind === 'date' ? 'date' : 'text'} className="input w-full" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            ) : (
              <dd className={kind === 'area' ? 'max-h-60 overflow-auto whitespace-pre-wrap' : 'break-words'}>
                {key === 'url' ? <a className="link" href={safeHref(job.url)} target="_blank" rel="noopener noreferrer">{job.url}</a> : read(job, key) || '—'}
              </dd>
            )}
            {editNote(key, label)}
          </div>
        );
      })}
    </dl>
  );
  const saveAlert = saveError && <p role="alert" className="text-red-700 dark:text-red-400">{saveError}</p>;
  const saveCancel = <>
    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
    <button type="button" className="btn" disabled={busy} onClick={() => { setForm(null); setSaveError(''); }}>Cancel</button>
  </>;

  if (variant === 'jobs') {
    const warning = jobWarning(job);
    const age = postedAge(job.postedAt);
    return (
      <aside aria-label="Job details" className="panel flex flex-col gap-3.5 p-5 text-sm">
        {loading}
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-lg font-bold leading-snug text-strong">{job.title || '(no title)'}</h2>
            <button type="button" className="btn-icon" onClick={onClose} aria-label="Close panel">✕</button>
          </div>
          <div className="text-body">{[job.company, job.location].filter(Boolean).join(' · ')}</div>
          <div className="text-[13px] text-muted">
            {[jobFit(job), age && `posted ${age} ago`].filter(Boolean).join(' · ')}
            {' · '}<a className="link" href={safeHref(job.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
          </div>
        </div>
        {warning && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[13px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{warning}</div>}
        {fixCompanyBlock}
        {form ? (
          <>
            {fields}
            {saveAlert}
            <div className="flex gap-2">{saveCancel}</div>
          </>
        ) : (
          <section className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-[13px] font-semibold text-body">Description</h3>
              <button type="button" className="link text-[13px] font-semibold" onClick={startEdit}>Edit details</button>
            </div>
            {job.description || !(desc.isValidating || desc.data?.status === 'closed' || desc.data?.status === 'failed' || desc.error) ? (
              <div className="max-h-64 overflow-auto whitespace-pre-line text-[13px] leading-relaxed text-body">{job.description || '—'}</div>
            ) : desc.isValidating ? (
              <p className="text-[13px] text-muted">Loading description…</p>
            ) : desc.data?.status === 'closed' ? (
              <p className="text-[13px] text-amber-800 dark:text-amber-300">This job looks closed: {desc.data.reason}</p>
            ) : (
              <p className="text-[13px] text-muted" title={desc.data?.reason ?? errText(desc.error)}>
                Couldn't load the description · <a className="link" href={safeHref(job.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
                {' · '}<button type="button" className="link" onClick={() => void desc.mutate()}>Retry</button>
              </p>
            )}
            {FIELDS.map(({ key, label }) => editNote(key, label, true))}
          </section>
        )}
        <div className="flex items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          {status === 'new' ? (
            <>
              <button type="button" className="btn-success flex-1" disabled={busy} onClick={() => void review('approved')}>Approve</button>
              <button type="button" className="btn-outline" disabled={busy} onClick={() => void review('skipped')}>Skip</button>
            </>
          ) : (
            <>
              <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
              <button type="button" className="link font-semibold" disabled={busy} onClick={() => void review('new', false)}>Undo</button>
            </>
          )}
          <button type="button" className="ml-auto px-3 py-2 font-semibold text-body" onClick={() => onMove(1)}>Next ›</button>
        </div>
        <p className="text-xs text-muted">Keys: A approve · S skip · J/K next/previous · E edit</p>
      </aside>
    );
  }

  return scraper(<>
    {fixCompanyBlock}
    {fields}
    {saveAlert}
    <div className="flex flex-wrap gap-2">
      {form ? saveCancel : <button type="button" className="btn" onClick={startEdit}>Edit</button>}
      <span className="flex-1" />
      {status !== 'skipped' && <button type="button" className="btn" disabled={busy} onClick={() => void review('skipped')}>Skip</button>}
      {status !== 'approved' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void review('approved')}>Approve</button>}
    </div>
    <p className="text-xs text-muted">Keys: J next · K previous · A approve · S skip · E edit · Esc close</p>
  </>);
}
