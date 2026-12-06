import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { relativeTime } from '../../lib/bidsWords';
import { parseUtc } from '../../lib/jobScraperFilters';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import LoadingSpinner from '../LoadingSpinner';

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
export default function JobPanel({ id, onClose, onMove, onAdvance, onChanged, when = 'today' }: {
  id: string; onClose: () => void; onMove: (delta: 1 | -1) => void; onAdvance: () => void; onChanged: () => void;
  /** Wording for "from <site> ...": the day page says "today", the all-jobs list "that day". */
  when?: string;
}) {
  const { data: job, error, mutate } = useSWR(['job-scraper-job', id] as const, () => api.getScrapedJob(id));
  const [form, setForm] = useState<Record<string, string> | null>(null); // non-null = edit mode
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); } catch (e) { notify.error(e); } finally { setBusy(false); }
  }
  const review = (status: api.ReviewStatus) => job && run(async () => {
    await api.reviewDayJobs(job.day, { status, ids: [job.id] });
    await mutate();
    onChanged();
    onAdvance();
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
  return (
    <aside aria-label="Job review" className="w-full shrink-0 space-y-3 rounded border border-black/10 p-3 text-sm dark:border-white/10 lg:w-96">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Review job</span>
        <button type="button" className="btn" onClick={onClose} aria-label="Close panel">Close</button>
      </div>
      {error && <p role="alert" className="text-red-700 dark:text-red-400">Couldn't load this job: {errText(error)}</p>}
      {!job && !error && <LoadingSpinner text="Loading..." />}
      {job && (
        <>
          {job.suspectCompany && job.companyKey && (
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
          )}
          <dl className="space-y-2">
            {FIELDS.map(({ key, label, kind }) => {
              const edit = job.edits[key];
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
                  {edit && (
                    <div className="text-xs text-muted">
                      edited by {edit.by} · {relativeTime(parseUtc(edit.at).toISOString(), Date.now())}{' '}
                      <button type="button" className="link" disabled={busy || !!form} aria-label={`Undo ${label}`} onClick={() => void undo(key)}>Undo</button>
                    </div>
                  )}
                </div>
              );
            })}
          </dl>
          {saveError && <p role="alert" className="text-red-700 dark:text-red-400">{saveError}</p>}
          <div className="flex flex-wrap gap-2">
            {form ? (
              <>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
                <button type="button" className="btn" disabled={busy} onClick={() => { setForm(null); setSaveError(''); }}>Cancel</button>
              </>
            ) : (
              <button type="button" className="btn" onClick={startEdit}>Edit</button>
            )}
            <span className="flex-1" />
            {status !== 'skipped' && <button type="button" className="btn" disabled={busy} onClick={() => void review('skipped')}>Skip</button>}
            {status !== 'approved' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void review('approved')}>Approve</button>}
          </div>
          <p className="text-xs text-muted">Keys: J next · K previous · A approve · S skip · E edit · Esc close</p>
        </>
      )}
    </aside>
  );
}
