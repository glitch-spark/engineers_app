import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { Check, RotateCcw, Undo2, X } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { JobApplyInfoPatch, JobApplyWorkAuth } from '../../api/endpoints';
import Select from '../Select';
import Button from '../Button';
import { useModalDiscardGuard } from '../useModalDiscardGuard';
import { ErrorState, LoadingState } from '../states';
import { COUNTRIES } from '../../lib/countries';
import { notify } from '../../lib/notify';
import { APPROVABLE_BUCKETS, BUCKET_LABEL, formatDate } from './format';
import { useApproveJob } from './useApproveJob';
import { useRunRefresh } from './useRunRefresh';
import { safeHref } from '../../lib/safeHref';

const WORK_MODES = [
  { value: 'remote', label: 'Remote' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'onsite', label: 'On-site' },
  { value: 'unknown', label: 'Not stated' },
];
const CLEARANCE = [
  { value: 'none', label: 'Not required' },
  { value: 'preferred', label: 'Preferred' },
  { value: 'required', label: 'Required' },
];
const WORK_AUTH = [
  { value: 'none', label: 'No restriction' },
  { value: 'restricted', label: 'Limited to countries' },
];
const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code));

/** "US, gb" → ["US", "GB"]: work authorization is per country, so regions are dropped. */
const parseCountries = (text: string) =>
  [...new Set(text.split(/[,;\s]+/).map((p) => p.trim().toUpperCase()).filter((c) => COUNTRY_CODES.has(c)))];

type Location = { kind: 'country' | 'region'; value: string };

/** "US, GB, EU, Worldwide" → countries (ISO codes) and regions (anything else). */
function parseLocations(text: string): Location[] {
  return text
    .split(/[,;\n]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((value) => (COUNTRY_CODES.has(value.toUpperCase()) ? { kind: 'country', value: value.toUpperCase() } : { kind: 'region', value }));
}

const locationsText = (list: Location[] | undefined) => (list ?? []).map((l) => l.value).join(', ');

interface Form {
  title: string;
  company: string;
  workMode: string;
  locations: string;
  postedDate: string;
  clearance: string;
  workAuth: string;
  workAuthCountries: string;
  timezoneNote: string;
  jdText: string;
}

/**
 * A job as it was read, with its description, for anyone to check; admin and staff can correct it. A correction is
 * saved for the link, so everyone who uses the link sees it (and the AI isn't asked again). A job that couldn't be
 * fetched needs its description pasted here.
 *
 * A panel beside the list, not a dialog: the list stays usable, and choosing another job swaps what it shows.
 * Whoever owns the run (`canApprove`) can also approve the job here, moving it to Worth applying.
 */
export default function JobInfoPanel({
  rowId,
  runId,
  onClose,
  canEdit,
  canApprove = false,
  onChanged,
  onDirty,
}: {
  rowId: string;
  runId: string;
  onClose: () => void;
  canEdit: boolean;
  /** Show the approve action (any time no step is running). */
  canApprove?: boolean;
  /** The job moved between buckets: the counts changed. */
  onChanged?: () => void;
  /** The form has unsaved edits (or not): the page guards opening another job and leaving with it. */
  onDirty?: (dirty: boolean) => void;
}) {
  const refresh = useRunRefresh(runId);
  const { setApproved, busyId } = useApproveJob(runId, onChanged);
  const { data, isLoading, error, mutate } = useSWR(['job-apply-row', rowId], () => api.getJobApplyRow(rowId));
  const [form, setForm] = useState<Form | null>(null);
  const [base, setBase] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const syncedRow = useRef<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  // A different job: start from its data, not the previous one's. Below `lg` the panel sits above the list, so it is
  // scrolled into view (opening a job far down the list would otherwise show nothing).
  useEffect(() => {
    setForm(null);
    setBase(null);
    setConfirmReset(false);
    const panel = panelRef.current;
    panel?.focus({ preventScroll: true });
    if (panel && !window.matchMedia?.('(min-width: 1024px)').matches) {
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      panel.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    }
  }, [rowId]);

  useEffect(() => {
    if (!data || data._id !== rowId) return;
    const ex = (data.extraction ?? {}) as { clearance?: { level?: string }; workAuthorization?: JobApplyWorkAuth | null };
    const wa = ex.workAuthorization;
    const f: Form = {
      title: data.title ?? '',
      company: data.company ?? '',
      workMode: data.workMode ?? 'unknown',
      locations: locationsText(data.allowedLocations),
      postedDate: data.postedDate ? data.postedDate.slice(0, 10) : '',
      clearance: ex.clearance?.level ?? 'none',
      workAuth: wa?.restricted ? 'restricted' : 'none',
      workAuthCountries: wa?.restricted ? (wa.countries ?? []).join(', ') : '',
      timezoneNote: data.timezoneNote ?? '',
      jdText: data.jdText ?? '',
    };
    setForm(f);
    setBase(f);
  }, [data, rowId]);

  // Corrected by someone after this job was read: bring the run up to date, then this panel shows the correction.
  useEffect(() => {
    if (!data?.info || data.info.applied || syncedRow.current === rowId) return;
    syncedRow.current = rowId;
    api
      .syncJobApplyRunInfo(runId)
      .then((res) => (res.updated ? refresh() : undefined))
      .catch(() => undefined);
  }, [data, rowId, runId, refresh]);

  const dirty = !!form && !!base && (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== base[k]);
  const onDirtyRef = useRef(onDirty);
  onDirtyRef.current = onDirty;
  useEffect(() => onDirtyRef.current?.(dirty), [dirty]);
  useEffect(() => () => onDirtyRef.current?.(false), []);
  /** Close without asking (the edits were saved, discarded or replaced). */
  const close = () => {
    onDirtyRef.current?.(false);
    onClose();
  };
  // Escape and the X ask before discarding unsaved edits; another job is guarded by the page (`onDirty`).
  const [requestClose, discardDialog] = useModalDiscardGuard(dirty, close, { open: true, busy: saving || resetting });
  const set = (k: keyof Form) => (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !base) return;
    const patch: JobApplyInfoPatch = {};
    if (form.title !== base.title) patch.title = form.title.trim();
    if (form.company !== base.company) patch.company = form.company.trim();
    if (form.workMode !== base.workMode) patch.workMode = form.workMode as JobApplyInfoPatch['workMode'];
    if (form.locations !== base.locations) patch.allowedLocations = parseLocations(form.locations);
    if (form.postedDate !== base.postedDate) patch.postedDate = form.postedDate || null;
    if (form.clearance !== base.clearance) patch.clearance = form.clearance as JobApplyInfoPatch['clearance'];
    if (form.workAuth !== base.workAuth || form.workAuthCountries !== base.workAuthCountries) {
      // The posting's wording no longer describes a corrected restriction, so it is dropped.
      patch.workAuthorization =
        form.workAuth === 'none' ? null : { restricted: true, countries: parseCountries(form.workAuthCountries), note: null };
    }
    if (form.timezoneNote !== base.timezoneNote) patch.timezoneNote = form.timezoneNote.trim() || null;
    if (form.jdText !== base.jdText) patch.jdText = form.jdText;
    setSaving(true);
    try {
      await api.updateJobApplyRowInfo(rowId, patch);
      notify.success('Saved for everyone who uses this link');
      await refresh(); // the panel stays open on the job, now showing the saved info
    } catch (err) {
      notify.error(err, "Couldn't save the correction");
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      await api.resetJobApplyRowInfo(rowId);
      notify.info('Reading the job again with the AI');
      await refresh();
      close();
    } catch (err) {
      notify.error(err, "Couldn't reset the job");
    } finally {
      setResetting(false);
    }
  };

  const labelCls = 'block text-xs font-medium text-muted mb-1';
  const ro = !canEdit;
  const waNote = (data?.extraction as { workAuthorization?: JobApplyWorkAuth | null } | null)?.workAuthorization?.note;

  // Approval: a job that was read can be approved from any bucket in APPROVABLE_BUCKETS; one that wasn't has no
  // description to go on yet, so it is pasted below first (saving reads the job again). A job in Invalid role was
  // read: it is moved back from the job list.
  const screen = data?.screen ?? null;
  const approved = !!data?.forceInclude && screen === 'valid';
  const approvable = !!screen && APPROVABLE_BUCKETS.includes(screen);
  const unread = !!screen && screen !== 'valid' && screen !== 'invalid_role' && !approvable;
  const approving = busyId === rowId;

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label="Job info"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !document.documentElement.classList.contains('dialog-open')) {
          e.stopPropagation();
          requestClose();
        }
      }}
      className="panel w-full shrink-0 overflow-y-auto overscroll-contain p-4 outline-none lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:w-[26rem] lg:self-start"
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Job info</h3>
        <button type="button" className="btn-icon -mr-1 -mt-1" onClick={requestClose} aria-label="Close job info" title="Close job info">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {isLoading || !form ? (
        error ? (
          <ErrorState compact title="Couldn't load this job" error={error} onRetry={() => void mutate()} />
        ) : (
          <LoadingState size="sm" label="Loading the job…" />
        )
      ) : (
        <form onSubmit={save} className="space-y-3">
          {canApprove && screen && (approved || approvable || unread) && (
            <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-zinc-800 dark:text-zinc-100">
                  {approved ? (
                    <>
                      <span className="badge-success mr-2 align-middle">Approved</span>Counted as Worth applying
                    </>
                  ) : (
                    <>
                      <span className="font-medium">{BUCKET_LABEL[screen]}</span>
                      <span className="text-muted"> · not yet Worth applying</span>
                    </>
                  )}
                </p>
                {(approved || approvable) && (
                  <Button
                    variant={approved ? 'outline' : 'success'}
                    size="sm"
                    icon={approved ? <Undo2 className="h-3.5 w-3.5" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
                    busy={approving}
                    busyLabel={approved ? 'Undoing…' : 'Approving…'}
                    onClick={() => void setApproved(rowId, !approved)}
                    disabled={!approved && dirty}
                  >
                    {approved ? 'Undo approval' : 'Approve'}
                  </Button>
                )}
              </div>
              {!approved && approvable && (
                <p className="hint">
                  {dirty ? 'Save your changes first, then approve.' : 'Checked it? Approve to move this job to Worth applying.'}
                </p>
              )}
              {unread && (
                <p className="hint">
                  There is no readable description yet. Paste it below and save: the job is read again, and then it can be approved.
                </p>
              )}
            </div>
          )}
          <p className="hint">
            {data?.info && !data.info.applied
              ? 'Someone corrected this job after it was read. Updating…'
              : data?.info
                ? `Corrected by ${data.info.editedBy || 'someone'} · ${formatDate(data.info.editedAt)}. Everyone who uses this link sees it.`
                : data?.extractionSource === 'rules'
                  ? 'Read by rules (the AI was unavailable), so check it.'
                  : 'Read by the AI. If something is wrong, correct it: it is saved for everyone who uses this link.'}
            {safeHref(data?.url) && (
              <>
                {' '}
                <a href={safeHref(data?.url)} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline dark:text-sky-400">
                  Open the posting
                </a>
              </>
            )}
          </p>
          {canEdit && data?.url && (
            <LinkField
              url={data.url}
              onSave={async (url) => {
                await mutate(await api.updateJobApplyRowUrl(rowId, url), false);
                await refresh();
              }}
            />
          )}
          {data?.status === 'fetch_failed' && !form.jdText && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              The page couldn’t be fetched{data.statusReason ? ` (${data.statusReason})` : ''}. Paste the job description to read it.
            </p>
          )}

          <div>
            <label className={labelCls} htmlFor="ji-title">Title</label>
            <input id="ji-title" className="input w-full text-sm" value={form.title} onChange={(e) => set('title')(e.target.value)} readOnly={ro} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ji-company">Company</label>
            <input id="ji-company" className="input w-full text-sm" value={form.company} onChange={(e) => set('company')(e.target.value)} readOnly={ro} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select id="ji-mode" label="Work mode" labelClassName={labelCls} value={form.workMode} onChange={set('workMode')} options={WORK_MODES} disabled={ro} />
            <div>
              <label className={labelCls} htmlFor="ji-date">Posted</label>
              <input id="ji-date" type="date" className="input w-full text-sm" value={form.postedDate} onChange={(e) => set('postedDate')(e.target.value)} readOnly={ro} />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="ji-loc">Open to (countries or regions)</label>
            <input
              id="ji-loc"
              className="input w-full text-sm"
              placeholder="US, GB, EU, Worldwide"
              value={form.locations}
              onChange={(e) => set('locations')(e.target.value)}
              readOnly={ro}
            />
            <p className="hint mt-1">Two-letter country codes (US, GB) or regions (EU, LATAM, Worldwide), separated by commas. Empty: not stated.</p>
          </div>
          <Select id="ji-clr" label="Security clearance" labelClassName={labelCls} value={form.clearance} onChange={set('clearance')} options={CLEARANCE} disabled={ro} />
          <div>
            <Select id="ji-wa" label="Work authorization" labelClassName={labelCls} value={form.workAuth} onChange={set('workAuth')} options={WORK_AUTH} disabled={ro} />
            {form.workAuth === 'restricted' && (
              <input
                id="ji-wa-countries"
                aria-label="Countries the hire must be authorized to work in"
                className="input mt-2 w-full text-sm"
                placeholder="US, GB"
                value={form.workAuthCountries}
                onChange={(e) => set('workAuthCountries')(e.target.value)}
                readOnly={ro}
              />
            )}
            <p className="hint mt-1">
              {form.workAuth === 'restricted'
                ? 'Two-letter country codes. A profile in another country is blocked; empty: limited, countries not stated (needs a check).'
                : 'Only when the posting asks for citizenship, a visa, or the right to work somewhere. Where hires may live goes in Open to.'}
              {waNote && form.workAuth === base?.workAuth && ` Read as: “${waNote}”.`}
            </p>
          </div>
          <div>
            <label className={labelCls} htmlFor="ji-tz">Time zone note</label>
            <input id="ji-tz" className="input w-full text-sm" value={form.timezoneNote} onChange={(e) => set('timezoneNote')(e.target.value)} readOnly={ro} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ji-jd">Job description</label>
            <textarea
              id="ji-jd"
              className="input w-full resize-y font-mono text-xs leading-relaxed"
              rows={14}
              value={form.jdText}
              onChange={(e) => set('jdText')(e.target.value)}
              readOnly={ro}
              placeholder={ro ? 'No description' : 'Paste the job description here'}
            />
          </div>

          {confirmReset && (
            <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <p>
                This removes the correction for <strong>everyone</strong> who uses this link, and the AI reads the job again.
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn-outline btn-sm" onClick={() => setConfirmReset(false)} disabled={resetting}>
                  Keep it
                </button>
                <Button variant="danger" size="sm" onClick={() => void reset()} busy={resetting} busyLabel="Removing…">
                  Remove for everyone
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {canEdit && data?.info && (
                <button type="button" className="btn-outline btn-sm" onClick={() => setConfirmReset(true)} disabled={saving || resetting}>
                  <RotateCcw className="h-4 w-4" aria-hidden />
                  Re-read with AI
                </button>
              )}
            </div>
            {canEdit && (
              <Button type="submit" disabled={!dirty} busy={saving} busyLabel="Saving…">
                Save for everyone
              </Button>
            )}
          </div>
        </form>
      )}
      {discardDialog}
    </aside>
  );
}

/** The job's link, changeable (e.g. a job-board link to the employer's own posting). Inside the info form, so its
 * buttons never submit it and Enter saves only the link. */
function LinkField({ url, onSave }: { url: string; onSave: (url: string) => Promise<void> }) {
  const [value, setValue] = useState<string | null>(null); // non-null = editing
  const [busy, setBusy] = useState(false);
  const saving = useRef(false); // Enter and the button share it: one request at a time
  const save = async () => {
    if (saving.current || value === null || !value.trim()) return;
    saving.current = true;
    setBusy(true);
    try {
      await onSave(value.trim());
      notify.success('Link changed');
      setValue(null);
    } catch (err) {
      notify.error(err, "Couldn't change the link");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  if (value === null) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate text-muted" title={url}>{url}</span>
        <button type="button" className="btn-outline btn-sm" onClick={() => setValue(url)}>Change link</button>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-muted" htmlFor="ji-url">Link</label>
      <div className="flex gap-2">
        <input
          id="ji-url"
          className="input flex-1"
          type="url"
          value={value}
          maxLength={2000}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              // An IME's Enter confirms the composed text; it must not save (Modern Web Guidance: ime-safe-enter-submit).
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              void save();
            }
          }}
        />
        <Button size="sm" disabled={!value.trim()} busy={busy} busyLabel="Saving…" onClick={() => void save()}>
          Save link
        </Button>
        <button type="button" className="btn-outline btn-sm" disabled={busy} onClick={() => setValue(null)}>Cancel</button>
      </div>
      <p className="hint">The job keeps its description and reading. A job with no description yet is read again from the new link.</p>
    </div>
  );
}
