import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { JobProfileItem, JobsStep } from '../../api/endpoints';
import Button from '../Button';
import SidePanel from '../SidePanel';
import Spinner from '../Spinner';
import { SkeletonCard, SkeletonText } from '../LoadingSpinner';
import { ErrorState } from '../states';
import { AnswersSection, AskForm, CoverLetterSection } from '../interview/ApplicationQuestions';
import { TONE_CLASS, chipTone, statusLabel } from '../../lib/jobsChips';
import { relativeTime } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { safeHref } from '../../lib/safeHref';
import { checksWarning, postedAge } from '../jobScraper/reviewFacts';
import CompanyLine, { ManualTag } from './CompanyLine';
import CompanySizeField from '../CompanySizeField';

// A fixed (uploaded) resume counts too: its per-job copy (fork) is the tailoredJobId.
export const hasResume = (p: JobProfileItem) => (p.state === 'tailored' || p.state === 'fixed') && !!p.tailoredJobId;
/** A profile "Ready to apply ✓" can mark: a ready resume (fixed or tailored), not applied, not marked yet. */
export const canMark = (p: JobProfileItem) => (p.state === 'fixed' || p.state === 'tailored') && !p.appliedAt && !p.readyAt;

const PILL = 'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium';
const H = 'text-sm font-semibold text-strong';
/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';
const NO_DOWNLOADS: ReadonlySet<string> = new Set();

/**
 * One selected profile: name and status, its resume (file, PDF), the Bid Track line and, once a resume exists, a
 * cover letter and application questions, then "Ready to apply ✓". Only reads the resume; generating needs a press.
 */
function ProfileCard({ p, rowId, focus, minMatch, resumeModel, downloading, onDownload, onTailored, onChanged, onDirty }: {
  p: JobProfileItem; rowId: string; focus: boolean; minMatch: number; resumeModel?: string;
  /** This profile's PDF is downloading (the table's download key). */
  downloading: boolean;
  onDownload: (rowIds: string[], accountId?: string) => void; onTailored: () => void; onChanged: () => void;
  /** Questions pasted and not sent yet. */
  onDirty: (accountId: string, dirty: boolean) => void;
}) {
  const resume = hasResume(p);
  const { data, error, mutate, isValidating } = useSWR(resume ? ['resume-job', p.tailoredJobId] : null, () => api.getResumeJob(p.tailoredJobId!));
  const card = useRef<HTMLElement>(null);
  const letter = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    card.current?.scrollIntoView?.({ block: 'start' });
    (letter.current ?? card.current)?.focus({ preventScroll: true });
  }, [focus, !!data]); // eslint-disable-line react-hooks/exhaustive-deps -- re-run once the letter section has rendered
  // One request at a time per card: the pressed button spins, the others wait.
  const tailor = useAsyncAction(() => api.tailorJobApplyRow(rowId, { accountId: p.accountId, resumeModel }), { error: 'Could not start tailoring', onSuccess: onTailored });
  const mark = useAsyncAction(() => api.setJobRowReady(rowId, p.accountId, true), { error: 'Could not mark ready', onSuccess: onChanged });
  const unmark = useAsyncAction(() => api.setJobRowReady(rowId, p.accountId, false), { error: 'Could not undo', onSuccess: onChanged });
  const busy = tailor.pending || mark.pending || unmark.pending;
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
          <p className="text-sm text-muted">{p.score != null && <span className={p.score >= minMatch ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>Match {p.score}</span>}{p.score != null && ' · '}{bidTrack}</p>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-muted" title={p.file ?? undefined}>{p.file ?? 'No resume yet'}</span>
            {p.tailoredJobId && (
              <Button variant="outline" size="sm" className="shrink-0" icon={<Download className="h-3.5 w-3.5" aria-hidden />} aria-label={`Download ${p.name} PDF`}
                busy={downloading} busyLabel="Downloading…" onClick={() => onDownload([rowId], p.accountId)}>PDF</Button>
            )}
            {(p.state === 'needs_tailor' || p.state === 'failed') && (
              <Button variant="success" size="sm" className="shrink-0" aria-label={`Tailor ${p.name}`} busy={tailor.pending} busyLabel="Tailoring…" disabled={busy}
                onClick={() => void tailor.run()}>Tailor</Button>
            )}
          </div>
        </div>
        {resume && !data && (
          error
            ? <ErrorState compact title="Couldn't load the cover letter and questions" error={error} onRetry={() => void mutate()} retrying={isValidating} className="border-t border-zinc-200 dark:border-zinc-700" />
            : <div aria-hidden="true" className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-700"><SkeletonText lines={2} /><SkeletonText lines={2} /></div>
        )}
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
              <AnswersSection job={data} headingLevel={6} />
            </div>
          </>
        )}
        {canMark(p) && (
          <Button variant="success" className="w-full" aria-label={`Ready to apply: ${p.name}`} busy={mark.pending} busyLabel="Marking ready…" disabled={busy}
            onClick={() => void mark.run()}>Ready to apply ✓</Button>
        )}
        {p.readyAt && !p.appliedAt && (
          <p className="text-sm text-muted">Waiting for Bid Track to record the application ·{' '}
            <button type="button" className={`${LINK_BTN} text-sm`} disabled={busy} aria-busy={unmark.pending || undefined} onClick={() => void unmark.run()}>
              {unmark.pending ? <><Spinner size="xs" />Undoing…</> : 'Undo ready'}
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * One job on any tab: facts, per-profile resumes, the current step's actions and, once a resume exists, manual
 * cover letter and application questions. The table's handlers do the step actions (`busy` / `downloading` are the
 * table's, so the footer shows the running one and blocks a second); the applied status is read-only (Bid Track
 * records it).
 */
export default function JobSidePanel({ rowId, focusAccountId, step, minMatch, resumeModel, busy = null, downloading = NO_DOWNLOADS, onClose, onTailor, onDownload, onHide, onMoveToReview, onChanged, onDirty }: {
  rowId: string;
  /** Scroll to and highlight this profile's cover letter and questions (nothing is generated). */
  focusAccountId?: string;
  step: JobsStep;
  minMatch: number;
  /** The model picked on the page for tailoring; unset = the server's default. */
  resumeModel?: string;
  /** The table's running action (`tailor:<rowId>`, `hide:<rowId>`, `move:<rowId>`, …): its footer button spins, the others wait. */
  busy?: string | null;
  /** Downloads running (`job:<rowId>` for the job's PDFs, `pdf:<rowId>:<accountId>` for one profile's). */
  downloading?: ReadonlySet<string>;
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
  const { data: row, error: rowError, isValidating: rowLoading, mutate: reloadRow } = useSWR(['jobs-row', rowId], () => api.getJobRow(rowId), {
    refreshInterval: (d) => (d?.profiles.some((p) => p.state === 'tailoring') ? 5000 : 0),
  });
  const { data, error: infoError, isValidating: infoLoading, mutate: reloadInfo } = useSWR(['job-apply-row', rowId], () => api.getJobApplyRow(rowId));
  const [edit, setEdit] = useState<{ rowId: string; text: string } | null>(null);
  const [saving, setSaving] = useState<'save' | 'retailor' | null>(null);
  const [showJd, setShowJd] = useState(false);
  const jd = edit?.rowId === rowId ? edit.text : (data?.jdText ?? '');
  const dirty = !!data && jd !== (data.jdText ?? '');
  const [asking, setAsking] = useState<Record<string, boolean>>({});
  const askDirty = useCallback((acc: string, d: boolean) => setAsking((m) => (!!m[acc] === d ? m : { ...m, [acc]: d })), []);
  const [sizeDirty, setSizeDirty] = useState(false); // an unsaved company-size pick (it has its own Save)
  const unsaved = dirty || Object.values(asking).some(Boolean) || sizeDirty;
  useEffect(() => { onDirty?.(unsaved); }, [unsaved, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const profiles = row?.profiles ?? [];
  const retailor = profiles.filter((p) => p.state === 'tailored' && !p.appliedAt);
  const rowIds = [rowId];
  const tailoring = profiles.some((p) => p.state === 'tailoring');
  // A previous PDF stays downloadable while its re-tailor runs (the server keeps serving it).
  const hasPdf = profiles.some((p) => p.tailoredJobId);

  async function save(andRetailor: boolean) {
    if (saving) return;
    setSaving(andRetailor ? 'retailor' : 'save');
    try {
    let saved: api.JobApplyRowDetail;
    try {
      saved = await api.updateJobApplyRowInfo(rowId, { jdText: jd });
    } catch (e) {
      notify.error(e, 'Could not save the description');
      return;
    }
    // Show what was saved: the cached copy would still hold the old text, and the next edit would start from it.
    await reloadInfo((cur) => ({ ...cur, ...saved, jdText: saved?.jdText ?? jd }) as api.JobApplyRowDetail, { revalidate: false });
    // Saved: whatever happens next, the edit is no longer pending.
    setEdit(null);
    if (andRetailor) {
      // The server keeps the old PDF downloadable until the new one completes.
      const res = await Promise.allSettled(retailor.map((p) => api.tailorJobApplyRow(rowId, { accountId: p.accountId, resumeModel })));
      const failed = res.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed.length) notify.error(failed[0].reason, `Saved; ${res.length - failed.length} of ${res.length} re-tailored`);
      else notify.success(`Saved; re-tailoring ${res.length} resume${res.length === 1 ? '' : 's'}`);
    } else notify.success('Saved for everyone who uses this link');
    void reloadRow();
    onChanged();
    } finally {
      setSaving(null);
    }
  }

  const editing = edit?.rowId === rowId;
  const warning = row ? checksWarning(row.checks) : '';
  const age = postedAge(row?.postedDate ?? null);
  const working = busy !== null;
  const running = (kind: string) => busy === `${kind}:${rowId}`;
  const downloadingJob = downloading.has(`job:${rowId}`);
  const download = <Button variant="outline" icon={<Download className="h-4 w-4" aria-hidden />} busy={downloadingJob} busyLabel="Downloading…" onClick={() => onDownload(rowIds)}>Download PDFs</Button>;
  const jdOpen = showJd || editing;
  return (
    <SidePanel open title={row ? row.title || '(no title)' : rowError ? 'Job details' : 'Loading job…'}
      subtitle={row && <><CompanyLine company={row.company} location={row.location} employerHidden={row.employerHidden} />{row.manual && <ManualTag />}</>}
      onClose={onClose} dirty={unsaved} busy={saving !== null}
      footer={row && (
        <>
          {(step === 'ready' || step === 'tailored') && (
            <button type="button" className={`${LINK_BTN} mr-auto text-sm`} disabled={working} aria-busy={running('hide') || undefined} onClick={() => onHide(rowIds, true)}>
              {running('hide') ? <><Spinner size="xs" />Hiding…</> : 'Hide for me'}
            </button>
          )}
          {step === 'ready' && onMoveToReview && !hasPdf && (
            <Button variant="outline" busy={running('move')} busyLabel="Moving…" disabled={working} onClick={() => onMoveToReview(rowIds)}>Move to Review</Button>
          )}
          {step === 'ready' && hasPdf && download}
          {step === 'ready' && (
            <Button variant="success" busy={running('tailor')} busyLabel="Tailoring…" disabled={working || tailoring} onClick={() => onTailor(rowIds)}>
              {tailoring ? 'Tailoring…' : 'Tailor'}
            </Button>
          )}
          {(step === 'tailored' || step === 'ready_to_apply' || step === 'applied') && download}
          {step === 'hidden' && <Button variant="success" busy={running('unhide')} busyLabel="Unhiding…" disabled={working} onClick={() => onHide(rowIds, false)}>Unhide</Button>}
        </>
      )}>
      {!row ? (
        rowError ? (
          <ErrorState title="Couldn't load this job" error={rowError} onRetry={() => void reloadRow()} retrying={rowLoading} />
        ) : (
          <div className="space-y-5">
            <span role="status" className="sr-only">Loading job…</span>
            <SkeletonText lines={1} className="w-1/2" />
            <SkeletonCard className="h-48" />
          </div>
        )
      ) : (
      <div className="space-y-5 text-sm">
        <div className="space-y-3">
          <p className="text-sm text-muted">
            {age && `posted ${age} ago · `}
            <a className="link" href={safeHref(row.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
          </p>
          <CompanySizeField
            company={row.company} size={row.companySize} manual={row.sizeManual ?? null}
            blocked={row.suspectCompany ? 'Fix the company first' : undefined}
            onChanged={() => { void reloadRow(); onChanged(); }} onDirty={setSizeDirty}
          />
          {warning && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{warning}</div>}
        </div>

        <section className="space-y-5">
          <h3 className={H}>Profiles</h3>
          {profiles.map((p) => (
            <ProfileCard key={`${rowId}:${p.accountId}`} p={p} rowId={rowId} onDirty={askDirty} focus={p.accountId === focusAccountId} minMatch={minMatch} resumeModel={resumeModel}
              downloading={downloading.has(`pdf:${rowId}:${p.accountId}`)} onDownload={onDownload}
              onTailored={() => { void reloadRow(); onChanged(); }} onChanged={() => { void reloadRow(); onChanged(); }} />
          ))}
        </section>

        <section className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <h3 className={H}>
              <button type="button" className="inline-flex items-center gap-1" aria-expanded={jdOpen} onClick={() => setShowJd((v) => !v)}>
                Job description {jdOpen ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />} <span className="link font-semibold">{jdOpen ? 'Hide' : 'Show'}</span>
              </button>
            </h3>
            {!editing && <button type="button" className={`${LINK_BTN} text-sm font-semibold`} disabled={!data} onClick={() => setEdit({ rowId, text: data?.jdText ?? '' })}>Edit details</button>}
          </div>
          {editing ? (
            <>
              <label htmlFor="jsp-desc" className="sr-only">Description</label>
              <textarea id="jsp-desc" className="input w-full text-sm [field-sizing:content] min-h-40 max-h-[60dvh]" rows={10} value={jd} readOnly={saving !== null}
                onChange={(e) => setEdit({ rowId, text: e.target.value })} />
              <div className="flex flex-wrap items-center gap-2">
                {dirty && <Button variant="outline" size="sm" busy={saving === 'save'} busyLabel="Saving…" disabled={saving !== null} onClick={() => void save(false)}>Save</Button>}
                {dirty && retailor.length > 0 && <Button variant="success" size="sm" busy={saving === 'retailor'} busyLabel="Saving…" disabled={saving !== null} onClick={() => void save(true)}>Save &amp; re-tailor</Button>}
                <button type="button" className={`${LINK_BTN} text-sm`} disabled={saving !== null} onClick={() => setEdit(null)}>Cancel</button>
              </div>
            </>
          ) : showJd && (
            !data ? (
              infoError
                ? <ErrorState compact title="Couldn't load the description" error={infoError} onRetry={() => void reloadInfo()} retrying={infoLoading} />
                : <div><span role="status" className="sr-only">Loading the description…</span><SkeletonText lines={4} /></div>
            ) : <div className="max-h-64 overflow-auto overscroll-contain whitespace-pre-line break-words text-sm leading-relaxed text-body">{data.jdText || '—'}</div>
          )}
        </section>
      </div>
      )}
    </SidePanel>
  );
}
