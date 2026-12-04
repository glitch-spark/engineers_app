import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, ScanSearch } from 'lucide-react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import Segmented from '../Segmented';
import { selectionFor, toProfile, usable } from './ProfilePicker';

const PREFS_KEY = 'jobApplies.newRun';
const LAST_SHEET_KEY = 'jobApplies.lastSheetUrl';
// Edit/view links, published links (/d/e/…) and links pasted without https:// (the backend accepts all three).
const GSHEET_RE = /^(?:https:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]{10,}/;
const DEFAULT_MAX_AGE = 30;
const AGE_OPTIONS = [7, 14, 30, 60, 90];
const DEFAULT_THRESHOLD = 75;
const NO_UNCHECKED = new Set<string>();
const dateOf = (iso: string | null) => (iso ? iso.slice(0, 10) : 'date unknown');

type SourceKind = 'gsheet' | 'file';
type From = 'day' | 'sheet';

type Preview =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; data: api.JobSheetPreview }
  | { state: 'error'; message: string };

type Prefs = { maxAgeDays?: number; threshold?: number; profiles?: string[] };

function readPrefs(): Prefs {
  try {
    return JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** Shared with the screening report through localStorage. */
function savePrefs(patch: Prefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...patch }));
  } catch {
    /* storage unavailable: just don't remember */
  }
}

function rememberedMaxAge(): number {
  const age = Number(readPrefs().maxAgeDays);
  return age >= 1 && age <= 365 ? age : DEFAULT_MAX_AGE;
}

function rememberedThreshold(): number {
  const t = Number(readPrefs().threshold);
  return t >= 50 && t <= 95 ? t : DEFAULT_THRESHOLD;
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: just don't remember */
  }
}

function readLastSheet(): string {
  try {
    return window.localStorage.getItem(LAST_SHEET_KEY) ?? '';
  } catch {
    return '';
  }
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6" aria-label={title}>
      <div className="flex items-start gap-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
          {n}
        </span>
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
          {hint && <p className="hint mt-0.5">{hint}</p>}
        </div>
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

/**
 * Step 1 of a run: the job sheet. "Check jobs" fetches and screens every job; profiles are picked afterwards in the
 * screening report, per location group, once it's known which jobs are worth applying to.
 */
export default function NewRunPanel() {
  const navigate = useNavigate();
  const ids = { sheet: useId(), file: useId(), day: useId(), age: useId(), score: useId(), applied: useId() };
  const [params] = useSearchParams();
  const dayParam = params.get('day');

  const [from, setFrom] = useState<From>('day');
  const [pickedDay, setPickedDay] = useState(dayParam ?? '');
  const [profileIds, setProfileIds] = useState<string[]>(() => (Array.isArray(readPrefs().profiles) ? readPrefs().profiles! : []));
  const [threshold, setThreshold] = useState(rememberedThreshold);
  const [maxAge, setMaxAge] = useState(rememberedMaxAge);
  const [error, setError] = useState('');
  const [started, setStarted] = useState<{ runId: string; total: number; fromDay: api.JobApplyFromDay } | null>(null);
  const [showApplied, setShowApplied] = useState(false);

  const clearResult = () => { setStarted(null); setError(''); setShowApplied(false); };
  const { data: days } = useSWR('job-scraper-days', () => api.listScrapeDays(30));
  const { data: accounts } = useSWR('job-applies-profiles', () => api.listAccounts({ limit: 200 }));
  const profiles = (accounts?.accounts ?? []).map((a) => toProfile(a)).filter(usable);
  const day = pickedDay || days?.find((d) => d.approved > 0)?.day || '';
  const dayOptions = [...new Set([...(dayParam ? [dayParam] : []), ...(days ?? []).filter((d) => d.approved > 0).map((d) => d.day)])].sort().reverse();
  const { data: dayInfo } = useSWR(day ? (['job-scraper-day', day] as const) : null, () => api.getScrapeDay(day));
  const approved = dayInfo?.day === day ? dayInfo.approved : null;
  const chosen = profiles.filter((p) => profileIds.includes(p._id));

  const [sourceKind, setSourceKind] = useState<SourceKind>('gsheet');
  const [sheetUrl, setSheetUrl] = useState(readLastSheet);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview>({ state: 'idle' });
  const [submitting, setSubmitting] = useState(false);

  // Check the sheet as soon as there is one: a pasted link (debounced) or a picked file.
  const trimmedUrl = sheetUrl.trim();
  const source: api.JobApplySource | null =
    sourceKind === 'gsheet' ? (GSHEET_RE.test(trimmedUrl) ? { sheetUrl: trimmedUrl } : null) : file ? { file } : null;
  const sourceKey = sourceKind === 'gsheet' ? trimmedUrl : file ? `${file.name}:${file.size}:${file.lastModified}` : '';
  const sourceRef = useRef(source);
  sourceRef.current = source;
  useEffect(() => {
    if (from !== 'sheet') return;
    const current = sourceRef.current;
    if (!current) {
      setPreview(
        sourceKind === 'gsheet' && trimmedUrl
          ? { state: 'error', message: 'That isn’t a Google Sheets link (https://docs.google.com/spreadsheets/d/…).' }
          : { state: 'idle' },
      );
      return;
    }
    let cancelled = false;
    setPreview({ state: 'checking' });
    const timer = window.setTimeout(
      async () => {
        try {
          const res = await api.previewJobSheet(current);
          if (cancelled) return;
          setPreview(res.total ? { state: 'ok', data: res } : { state: 'error', message: 'No job rows with a URL were found.' });
        } catch (err) {
          if (!cancelled) setPreview({ state: 'error', message: err instanceof Error ? err.message : 'Could not read the sheet.' });
        }
      },
      sourceKind === 'gsheet' ? 600 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [from, sourceKey, sourceKind, trimmedUrl]);

  const sheetBlocker =
    preview.state === 'checking' ? 'Reading the sheet…' : preview.state !== 'ok' ? 'Add a job sheet to start' : null;
  const dayBlocker = !day || approved === null ? 'Pick a day to start' : approved === 0 ? 'That day has no approved jobs' : null;
  const blocker = from === 'day' ? dayBlocker : sheetBlocker;

  const startFromDay = async () => {
    // No profiles: the run waits at 'screened' for them per location group, like a sheet run.
    const res = await api.createJobApplyRun(
      { day },
      { maxAgeDays: maxAge, threshold, ...(chosen.length ? { selection: selectionFor(chosen, NO_UNCHECKED) } : {}) },
    );
    savePrefs({ profiles: chosen.map((p) => p._id), threshold, maxAgeDays: maxAge });
    const f = res.fromDay;
    if (f && f.alreadyAppliedCount > 0) {
      setStarted({ runId: res.runId, total: res.total, fromDay: f });
      return;
    }
    notify.success(f ? `Started ${day} · ${f.withText} with descriptions — no page fetch` : `Started from ${day}: ${res.total} jobs`);
    navigate(`/job-applies/${res.runId}`);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const current = sourceRef.current;
    if (blocker || submitting || started || (from === 'sheet' && !current)) return;
    setSubmitting(true);
    setError('');
    setStarted(null);
    try {
      if (from === 'day') {
        await startFromDay();
        return;
      }
      const res = await api.createJobApplyRun(current!, { maxAgeDays: rememberedMaxAge() });
      if (sourceKind === 'gsheet') store(LAST_SHEET_KEY, trimmedUrl);
      notify.success(`Checking ${res.total} jobs`);
      navigate(`/job-applies/${res.runId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the run.');
      notify.error(err, 'Could not start checking the jobs');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="panel overflow-hidden" aria-label="New run">
      <div className="space-y-7 p-6">
        <h2 className="card-title">New run</h2>

        <Step n={1} title="Jobs from">
          <Segmented
            label="Jobs from"
            value={from}
            onChange={(v) => { setFrom(v); clearResult(); }}
            options={[
              { value: 'day', label: 'A scraper day' },
              { value: 'sheet', label: 'A Google Sheet' },
            ]}
          />
        </Step>

        {from === 'day' && (
          <Step n={2} title="Day and profiles" hint="Approved jobs on the day; already-read jobs need no fetch or AI.">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor={ids.day} className="sr-only">Scraper day</label>
              <select id={ids.day} className="input w-auto" value={day} onChange={(e) => { setPickedDay(e.target.value); clearResult(); }}>
                {!day && <option value="">No days with approved jobs</option>}
                {day && !dayOptions.includes(day) && <option value={day}>{day}</option>}
                {dayOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              {approved !== null && <span className="text-sm font-medium">{approved.toLocaleString('en-US')} approved</span>}
            </div>
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Profiles</legend>
              {profiles.length === 0 && <p className="hint">No profile with a resume or template yet.</p>}
              {profiles.map((p) => (
                <label key={p._id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={profileIds.includes(p._id)}
                    onChange={(e) => setProfileIds((ids) => (e.target.checked ? [...ids, p._id] : ids.filter((i) => i !== p._id)))}
                  />
                  {p.name}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap items-end gap-6">
              <label htmlFor={ids.score} className="form-label w-64">
                Minimum match score <span className="font-semibold tabular-nums">{threshold}</span>
                <input id={ids.score} type="range" min={50} max={95} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="mt-1 w-full accent-sky-600" />
              </label>
              <label htmlFor={ids.age} className="form-label">
                Max posting age
                <select id={ids.age} className="input" value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))}>
                  {[...new Set([...AGE_OPTIONS, maxAge])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} days</option>)}
                </select>
              </label>
            </div>
          </Step>
        )}

        {from === 'sheet' && <Step n={2} title="Job sheet" hint="One job per row: a URL, plus the description if you have it.">
          <Segmented
            label="Source"
            value={sourceKind}
            onChange={setSourceKind}
            options={[
              { value: 'gsheet', label: 'Google Sheet link' },
              { value: 'file', label: 'Upload file' },
            ]}
          />
          {sourceKind === 'gsheet' ? (
            <>
              <label htmlFor={ids.sheet} className="sr-only">
                Google Sheets link
              </label>
              <input
                id={ids.sheet}
                type="url"
                inputMode="url"
                placeholder="https://docs.google.com/spreadsheets/d/…"
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                aria-invalid={preview.state === 'error'}
                aria-describedby={`${ids.sheet}-status`}
                className="input"
              />
            </>
          ) : (
            <label
              htmlFor={ids.file}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-zinc-300 px-4 py-3 text-sm text-zinc-600 hover:border-zinc-400 focus-within:ring-2 focus-within:ring-sky-600 dark:border-zinc-600 dark:text-zinc-300"
            >
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden />
              <span className="truncate">{file ? file.name : 'Choose an .xlsx or .csv file'}</span>
              <input
                id={ids.file}
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                aria-describedby={`${ids.sheet}-status`}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
          <p id={`${ids.sheet}-status`} role="status" className="flex items-start gap-1.5 text-sm">
            {preview.state === 'checking' && (
              <>
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-zinc-500" aria-hidden />
                <span className="text-zinc-600 dark:text-zinc-400">Reading the sheet…</span>
              </>
            )}
            {preview.state === 'ok' && (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                <span className="text-zinc-700 dark:text-zinc-300">
                  <span className="font-medium">{preview.data.title}</span> ·{' '}
                  {preview.data.links && preview.data.links !== preview.data.total
                    ? `${preview.data.links} links → ${preview.data.total} unique jobs`
                    : `${preview.data.total} jobs`}
                  {(preview.data.duplicates || preview.data.cleaned) ? (
                    <span className="hint">
                      {' '}
                      ({[
                        preview.data.duplicates ? `${preview.data.duplicates} duplicates` : '',
                        preview.data.cleaned ? `${preview.data.cleaned} cleaned` : '',
                      ]
                        .filter(Boolean)
                        .join(', ')})
                    </span>
                  ) : null}{' '}
                  · {preview.data.withDescription} with descriptions · {preview.data.urlOnly} links to fetch
                  {preview.data.blocked ? (
                    <span className="block text-amber-700 dark:text-amber-400">
                      {preview.data.blocked} on LinkedIn / Indeed / Glassdoor can’t be fetched — paste their description
                      into the sheet to include them.
                    </span>
                  ) : null}
                </span>
              </>
            )}
            {preview.state === 'error' && (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
                <span className="text-red-700 dark:text-red-400">{preview.message}</span>
              </>
            )}
            {preview.state === 'idle' && (
              <span className="hint">
                {sourceKind === 'gsheet'
                  ? 'Share it as “Anyone with the link → Viewer”. The tab in the link is used.'
                  : 'A URL column is required; a job-description column is optional (URL-only rows are fetched).'}
              </span>
            )}
          </p>
        </Step>}

        {error && (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-red-700 dark:text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {error}
          </p>
        )}
        {started && (
          <div role="status" className="space-y-1 text-sm text-zinc-700 dark:text-zinc-300">
            <p className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
              {started.fromDay.withText} with descriptions — no page fetch · {started.total} jobs in the run ·{' '}
              <Link to={`/job-applies/${started.runId}`} className="font-medium text-sky-700 hover:underline dark:text-sky-400">Open the run</Link>
            </p>
            {started.fromDay.alreadyAppliedCount > 0 && (
              <div>
                <button type="button" className="font-medium underline" aria-expanded={showApplied} aria-controls={ids.applied} onClick={() => setShowApplied((v) => !v)}>
                  {started.fromDay.alreadyAppliedCount} already applied — left out <span aria-hidden>▾</span>
                </button>
                {showApplied && (
                  <ul id={ids.applied} className="mt-1 list-disc pl-5">
                    {started.fromDay.alreadyApplied.map((a) => (
                      <li key={a.url}>{a.company} · {a.title} · {dateOf(a.appliedAt)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50/70 px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900/40">
        <p className="text-sm text-zinc-600 dark:text-zinc-400" aria-live="polite">
          {blocker ?? (from === 'day' ? 'Next: the approved jobs are scored against your profiles.' : 'Next: we open every link, drop closed, old and on-site jobs, and group the rest by location.')}
        </p>
        <button type="submit" className="btn" disabled={!!blocker || submitting || !!started}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ScanSearch className="h-4 w-4" aria-hidden />}
          {from === 'day' && chosen.length ? 'Start run' : 'Check jobs'}
        </button>
      </div>
    </form>
  );
}
