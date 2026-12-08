import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { JobProfileItem, JobsStep } from '../../api/endpoints';
import SidePanel from '../SidePanel';
import { AnswersSection, AskForm, CoverLetterSection } from '../interview/ApplicationQuestions';
import { chipText } from '../../lib/jobsChips';
import { relativeTime } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { checksWarning, postedAge } from '../jobScraper/reviewFacts';

// A fixed (uploaded) resume counts too: its per-job copy (fork) is the tailoredJobId.
export const hasResume = (p: JobProfileItem) => (p.state === 'tailored' || p.state === 'fixed') && !!p.tailoredJobId;

const STATE_LABEL: Partial<Record<JobProfileItem['state'], string>> = { tailored: 'Tailored ✓', tailoring: 'Tailoring…', needs_tailor: 'Needs tailoring', failed: 'Tailoring failed' };
const h4 = 'text-[13px] font-semibold text-body';

/**
 * One selected profile: its resume (file, PDF), state, Bid Track line and, once a resume exists, a cover letter and
 * application questions. Only reads the resume; generating needs a button press.
 */
function ProfileCard({ p, rowId, focus, minMatch, onDownload, onTailored, onChanged }: {
  p: JobProfileItem; rowId: string; focus: boolean; minMatch: number;
  onDownload: (rowIds: string[], accountId?: string) => void; onTailored: () => void; onChanged: () => void;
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
  async function tailor() {
    setBusy(true);
    try {
      await api.tailorJobApplyRow(rowId, { accountId: p.accountId });
      onTailored();
    } catch (e) {
      notify.error(e, 'Could not start tailoring');
    } finally {
      setBusy(false);
    }
  }
  const state = p.state === 'fixed' ? `Fixed${p.file ? ` · ${p.file}` : ''}` : STATE_LABEL[p.state] ?? chipText(p, minMatch);
  return (
    <section ref={card} tabIndex={-1} aria-label={`${p.name} profile`} data-focused={focus || undefined}
      className={`space-y-3 rounded-xl border border-zinc-200 p-3 outline-none dark:border-zinc-700 ${focus ? 'ring-2 ring-sky-400' : ''}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="font-semibold text-strong">{p.name}</h4>
        <span className={`text-[13px] ${p.appliedAt ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-muted'}`}>{p.appliedAt ? chipText(p, minMatch) : state}</span>
      </div>
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="truncate text-muted">{p.file ?? 'No resume yet'}</span>
        {p.tailoredJobId && <button type="button" className="btn-outline btn-sm" aria-label={`Download ${p.name} PDF`} onClick={() => onDownload([rowId], p.accountId)}>PDF ↓</button>}
        {(p.state === 'needs_tailor' || p.state === 'failed') && <button type="button" className="btn-success btn-sm" aria-label={`Tailor ${p.name}`} disabled={busy} onClick={() => void tailor()}>{busy ? 'Tailoring…' : 'Tailor'}</button>}
      </div>
      <p className="text-xs text-muted">{p.appliedAt ? `Applied ${relativeTime(p.appliedAt, Date.now())} via Bid Track` : 'Not applied yet'}</p>
      {resume && data && (
        <>
          <div ref={letter} role="group" tabIndex={-1} aria-label={`${p.name} cover letter`} className="space-y-2 rounded-lg outline-none">
            <h5 className={h4}>Cover letter</h5>
            <CoverLetterSection job={data} compact onChanged={() => { void mutate(); onChanged(); }} />
          </div>
          <div role="group" aria-label={`${p.name} application questions`} className="space-y-2">
            <h5 className={h4}>Application questions</h5>
            <AnswersSection job={data} />
            <AskForm job={data} compact onChanged={() => { void mutate(); onChanged(); }} />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * One job on any tab: facts, per-profile resumes, the current step's actions and, once a resume exists, manual
 * cover letter and application questions. The table's handlers do the step actions; the applied status is read-only
 * (Bid Track records it).
 */
export default function JobSidePanel({ rowId, focusAccountId, step, minMatch, onClose, onTailor, onDownload, onHide, onChanged }: {
  rowId: string;
  /** Scroll to and highlight this profile's cover letter and questions (nothing is generated). */
  focusAccountId?: string;
  step: JobsStep;
  minMatch: number;
  onClose: () => void;
  onTailor: (rowIds: string[]) => void;
  onDownload: (rowIds: string[], accountId?: string) => void;
  onHide: (rowIds: string[], hidden: boolean) => void;
  /** Rows may have moved: refresh the table. */
  onChanged: () => void;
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
  const h3 = 'text-[13px] font-semibold text-body';
  return (
    <SidePanel open title={row ? row.title || '(no title)' : ''} subtitle={row && [row.company, row.location].filter(Boolean).join(' · ')} onClose={onClose} dirty={dirty}
      footer={
        <>
          {(step === 'ready' || step === 'tailored') && <button type="button" className="link mr-auto text-[13px]" onClick={() => onHide(rowIds, true)}>Hide for me</button>}
          {step === 'ready' && hasPdf && <button type="button" className="btn-outline" onClick={() => onDownload(rowIds)}>Download PDFs</button>}
          {step === 'ready' && <button type="button" className="btn-success" disabled={tailoring} onClick={() => onTailor(rowIds)}>{tailoring ? 'Tailoring…' : 'Tailor'}</button>}
          {(step === 'tailored' || step === 'applied') && <button type="button" className="btn-success" onClick={() => onDownload(rowIds)}>Download PDFs</button>}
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

        <section className="space-y-3">
          <h3 className={h3}>Profiles</h3>
          {profiles.map((p) => (
            <ProfileCard key={p.accountId} p={p} rowId={rowId} focus={p.accountId === focusAccountId} minMatch={minMatch} onDownload={onDownload}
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
