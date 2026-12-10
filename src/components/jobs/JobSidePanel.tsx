import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { JobProfileItem, JobsStep } from '../../api/endpoints';
import SidePanel from '../SidePanel';
import { AnswersSection, AskForm, CoverLetterSection } from '../interview/ApplicationQuestions';
import { TONE_CLASS, chipTone, statusLabel } from '../../lib/jobsChips';
import { relativeTime } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { checksWarning, postedAge } from '../jobScraper/reviewFacts';
import CompanyLine, { ManualTag } from './CompanyLine';

// A fixed (uploaded) resume counts too: its per-job copy (fork) is the tailoredJobId.
export const hasResume = (p: JobProfileItem) => (p.state === 'tailored' || p.state === 'fixed') && !!p.tailoredJobId;
/** A profile "Ready to apply ✓" can mark: a ready resume (fixed or tailored), not applied, not marked yet. */
export const canMark = (p: JobProfileItem) => (p.state === 'fixed' || p.state === 'tailored') && !p.appliedAt && !p.readyAt;

const PILL = 'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium';
const H = 'text-[13px] font-semibold text-strong';

/**
 * One selected profile: name and status, its resume (file, PDF), the Bid Track line and, once a resume exists, a
 * cover letter and application questions, then "Ready to apply ✓". Only reads the resume; generating needs a press.
 */
function ProfileCard({ p, rowId, focus, minMatch, onDownload, onTailored, onChanged, onDirty }: {
  p: JobProfileItem; rowId: string; focus: boolean; minMatch: number;
  onDownload: (rowIds: string[], accountId?: string) => void; onTailored: () => void; onChanged: () => void;
  /** Questions pasted and not sent yet. */
  onDirty: (accountId: string, dirty: boolean) => void;
}) {
  const resume = hasResume(p);
  const { data, mutate } = useSWR(resume ? ['resume-job', p.tailoredJobId] : null, () => api.getResumeJob(p.tailoredJobId!));
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLElement>(null);
  const letter = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    card.current?.scrollIntoView?.({ block: 'start' });
    (letter.current ?? card.current)?.focus({ preventScroll: true });
  }, [focus, !!data]); // eslint-disable-line react-hooks/exhaustive-deps -- re-run once the letter section has rendered
  async function act(fn: () => Promise<unknown>, fail: string, done: () => void) {
    setBusy(true);
    try {
      await fn();
      done();
    } catch (e) {
      notify.error(e, fail);
    } finally {
      setBusy(false);
    }
  }
  const tailor = () => act(() => api.tailorJobApplyRow(rowId, { accountId: p.accountId }), 'Could not start tailoring', onTailored);
  const ready = (on: boolean) => act(() => api.setJobRowReady(rowId, p.accountId, on), on ? 'Could not mark ready' : 'Could not undo', onChanged);
  const askDirty = useCallback((d: boolean) => onDirty(p.accountId, d), [onDirty, p.accountId]);
  const bidTrack = p.appliedAt ? `Applied ${relativeTime(p.appliedAt, Date.now())} via Bid Track` : 'Not applied yet';
  return (
    <section ref={card} tabIndex={-1} aria-label={`${p.name} profile`} data-focused={focus || undefined}
      className={`rounded-xl border-2 bg-white shadow-sm outline-none dark:bg-zinc-950 ${
        focus ? 'border-sky-500 ring-2 ring-sky-300/70 dark:border-sky-400 dark:ring-sky-500/40' : 'border-zinc-300 dark:border-zinc-600'}`}>
      {/* The header sticks to the top of the panel while this card scrolls, so a long card (letter, answers) still says whose it is.
          -top-4 cancels the panel body's p-4 (SidePanel): a sticky box otherwise stops inside that padding, with text scrolling above it. */}
      <header className="sticky -top-4 z-10 flex items-center justify-between gap-3 rounded-t-[0.7rem] border-b border-zinc-200 bg-zinc-100 px-4 py-2.5 dark:border-zinc-700 dark:bg-zinc-900">
        <h4 className="truncate text-[15px] font-semibold text-strong">{p.name}</h4>
        <span className={`${PILL} ${TONE_CLASS[chipTone(p)]}`}>{statusLabel(p, minMatch)}</span>
      </header>
      <div className="space-y-4 p-4">
        <div className="space-y-2">
          <p className="text-[13px] text-muted">{p.score != null && <span className={p.score >= minMatch ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>Match {p.score}</span>}{p.score != null && ' · '}{bidTrack}</p>
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="truncate text-muted">{p.file ?? 'No resume yet'}</span>
            {p.tailoredJobId && <button type="button" className="btn-outline btn-sm" aria-label={`Download ${p.name} PDF`} onClick={() => onDownload([rowId], p.accountId)}>PDF ↓</button>}
            {(p.state === 'needs_tailor' || p.state === 'failed') && <button type="button" className="btn-success btn-sm" aria-label={`Tailor ${p.name}`} disabled={busy} onClick={() => void tailor()}>{busy ? 'Tailoring…' : 'Tailor'}</button>}
          </div>
        </div>
        {resume && data && (
          <>
            <div ref={letter} role="group" tabIndex={-1} aria-label={`${p.name} cover letter`} className="space-y-2 border-t border-zinc-200 pt-4 outline-none dark:border-zinc-700">
              <h5 className={H}>Cover letter</h5>
              <CoverLetterSection job={data} onChanged={() => { void mutate(); onChanged(); }} />
            </div>
            {/* The paste box and its button come before the answers: they stay put as answers pile up below. */}
            <div role="group" aria-label={`${p.name} application questions`} className="space-y-4 border-t border-zinc-200 pt-4 dark:border-zinc-700">
              <h5 className={H}>Application questions</h5>
              <AskForm job={data} onDirty={askDirty} onChanged={() => { void mutate(); onChanged(); }} />
              <AnswersSection job={data} />
            </div>
          </>
        )}
        {canMark(p) && (
          <button type="button" className="btn-success w-full justify-center" aria-label={`Ready to apply: ${p.name}`} disabled={busy} onClick={() => void ready(true)}>Ready to apply ✓</button>
        )}
        {p.readyAt && !p.appliedAt && (
          <p className="text-[13px] text-muted">Waiting for Bid Track to record the application · <button type="button" className="link text-[13px]" disabled={busy} onClick={() => void ready(false)}>Undo ready</button></p>
        )}
      </div>
    </section>
  );
}

/**
 * One job on any tab: facts, per-profile resumes, the current step's actions and, once a resume exists, manual
 * cover letter and application questions. The table's handlers do the step actions; the applied status is read-only
 * (Bid Track records it).
 */
export default function JobSidePanel({ rowId, focusAccountId, step, minMatch, onClose, onTailor, onDownload, onHide, onMoveToReview, onChanged, onDirty }: {
  rowId: string;
  /** Scroll to and highlight this profile's cover letter and questions (nothing is generated). */
  focusAccountId?: string;
  step: JobsStep;
  minMatch: number;
  onClose: () => void;
  onTailor: (rowIds: string[]) => void;
  onDownload: (rowIds: string[], accountId?: string) => void;
  onHide: (rowIds: string[], hidden: boolean) => void;
  /** To tailor: send the job back to To review (not approved). */
  onMoveToReview?: (rowIds: string[]) => void;
  /** Rows may have moved: refresh the table. */
  onChanged: () => void;
  /** Unsaved work in the panel (a description edit, pasted questions): the page's discard guard. */
  onDirty?: (dirty: boolean) => void;
}) {
  // Every selected profile (the table's rows only list the tab's), and the panel stays on this job when it moves tab.
  const { data: row, mutate: reloadRow } = useSWR(['jobs-row', rowId], () => api.getJobRow(rowId), {
    refreshInterval: (d) => (d?.profiles.some((p) => p.state === 'tailoring') ? 5000 : 0),
  });
  const { data } = useSWR(['job-apply-row', rowId], () => api.getJobApplyRow(rowId));
  const [edit, setEdit] = useState<{ rowId: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showJd, setShowJd] = useState(false);
  const jd = edit?.rowId === rowId ? edit.text : (data?.jdText ?? '');
  const dirty = !!data && jd !== (data.jdText ?? '');
  const [asking, setAsking] = useState<Record<string, boolean>>({});
  const askDirty = useCallback((acc: string, d: boolean) => setAsking((m) => (!!m[acc] === d ? m : { ...m, [acc]: d })), []);
  const unsaved = dirty || Object.values(asking).some(Boolean);
  useEffect(() => { onDirty?.(unsaved); }, [unsaved, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const profiles = row?.profiles ?? [];
  const retailor = profiles.filter((p) => p.state === 'tailored' && !p.appliedAt);
  const rowIds = [rowId];
  const tailoring = profiles.some((p) => p.state === 'tailoring');
  // A previous PDF stays downloadable while its re-tailor runs (the server keeps serving it).
  const hasPdf = profiles.some((p) => p.tailoredJobId);

  async function save(andRetailor: boolean) {
    setSaving(true);
    try {
      await api.updateJobApplyRowInfo(rowId, { jdText: jd });
    } catch (e) {
      notify.error(e, 'Could not save the description');
      setSaving(false);
      return;
    }
    // Saved: whatever happens next, the edit is no longer pending.
    setEdit(null);
    if (andRetailor) {
      // The server keeps the old PDF downloadable until the new one completes.
      const res = await Promise.allSettled(retailor.map((p) => api.tailorJobApplyRow(rowId, { accountId: p.accountId })));
      const failed = res.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed.length) notify.error(failed[0].reason, `Saved; ${res.length - failed.length} of ${res.length} re-tailored`);
      else notify.success(`Saved; re-tailoring ${res.length} resume${res.length === 1 ? '' : 's'}`);
    } else notify.success('Saved for everyone who uses this link');
    void reloadRow();
    onChanged();
    setSaving(false);
  }

  const editing = edit?.rowId === rowId;
  const warning = row ? checksWarning(row.checks) : '';
  const age = postedAge(row?.postedDate ?? null);
  const h3 = H;
  return (
    <SidePanel open title={row ? row.title || '(no title)' : ''} subtitle={row && <><CompanyLine company={row.company} location={row.location} employerHidden={row.employerHidden} />{row.manual && <ManualTag />}</>} onClose={onClose} dirty={unsaved}
      footer={
        <>
          {(step === 'ready' || step === 'tailored') && <button type="button" className="link mr-auto text-[13px]" onClick={() => onHide(rowIds, true)}>Hide for me</button>}
          {step === 'ready' && onMoveToReview && !hasPdf && <button type="button" className="btn-outline" onClick={() => onMoveToReview(rowIds)}>Move to Review</button>}
          {step === 'ready' && hasPdf && <button type="button" className="btn-outline" onClick={() => onDownload(rowIds)}>Download PDFs</button>}
          {step === 'ready' && <button type="button" className="btn-success" disabled={tailoring} onClick={() => onTailor(rowIds)}>{tailoring ? 'Tailoring…' : 'Tailor'}</button>}
          {(step === 'tailored' || step === 'ready_to_apply' || step === 'applied') && <button type="button" className="btn-outline" onClick={() => onDownload(rowIds)}>Download PDFs</button>}
          {step === 'hidden' && <button type="button" className="btn-success" onClick={() => onHide(rowIds, false)}>Unhide</button>}
        </>
      }>
      {!row ? <p role="status" className="text-sm text-muted">Loading…</p> : (
      <div className="space-y-5 text-sm">
        <div className="space-y-3">
          <p className="text-[13px] text-muted">
            {age && `posted ${age} ago · `}
            <a className="link" href={safeHref(row.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
          </p>
          {warning && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[13px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{warning}</div>}
        </div>

        <section className="space-y-5">
          <h3 className={h3}>Profiles</h3>
          {profiles.map((p) => (
            <ProfileCard key={`${rowId}:${p.accountId}`} p={p} rowId={rowId} onDirty={askDirty} focus={p.accountId === focusAccountId} minMatch={minMatch} onDownload={onDownload}
              onTailored={() => { void reloadRow(); onChanged(); }} onChanged={() => { void reloadRow(); onChanged(); }} />
          ))}
        </section>

        <section className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <h3 className={h3}>
              <button type="button" className="inline-flex gap-1" aria-expanded={showJd || editing} onClick={() => setShowJd((v) => !v)}>
                Job description <span aria-hidden>{showJd || editing ? '▾' : '▸'}</span> <span className="link font-semibold">{showJd || editing ? 'Hide' : 'Show'}</span>
              </button>
            </h3>
            {!editing && <button type="button" className="link text-[13px] font-semibold" disabled={!data} onClick={() => setEdit({ rowId, text: data?.jdText ?? '' })}>Edit details</button>}
          </div>
          {editing ? (
            <>
              <label htmlFor="jsp-desc" className="sr-only">Description</label>
              <textarea id="jsp-desc" className="input w-full text-sm" rows={10} value={jd} onChange={(e) => setEdit({ rowId, text: e.target.value })} />
              <div className="flex gap-2">
                {dirty && <button type="button" className="btn-outline btn-sm" disabled={saving} onClick={() => void save(false)}>Save</button>}
                {dirty && retailor.length > 0 && <button type="button" className="btn-success btn-sm" disabled={saving} onClick={() => void save(true)}>Save &amp; re-tailor</button>}
                <button type="button" className="link text-[13px]" disabled={saving} onClick={() => setEdit(null)}>Cancel</button>
              </div>
            </>
          ) : showJd && <div className="max-h-64 overflow-auto whitespace-pre-line text-[13px] leading-relaxed text-body">{data ? data.jdText || '—' : 'Loading…'}</div>}
        </section>
      </div>
      )}
    </SidePanel>
  );
}
