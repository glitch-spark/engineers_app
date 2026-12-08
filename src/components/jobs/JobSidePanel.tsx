import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { JobProfileItem, JobsStep } from '../../api/endpoints';
import SidePanel from '../SidePanel';
import ApplicationQuestions from '../interview/ApplicationQuestions';
import { chipText } from '../../lib/jobsChips';
import { relativeTime } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';

// A fixed (uploaded) resume counts too: its per-job copy (fork) is the tailoredJobId.
const hasResume = (p: JobProfileItem) => (p.state === 'tailored' || p.state === 'fixed') && !!p.tailoredJobId;

/** Cover letter and screening answers of one profile's resume. Only reads the resume; generating needs a button press. */
function ProfileQuestions({ p, onChanged }: { p: JobProfileItem; onChanged: () => void }) {
  const { data, mutate } = useSWR(['resume-job', p.tailoredJobId], () => api.getResumeJob(p.tailoredJobId!));
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-medium">{p.name}</h4>
      {data && <ApplicationQuestions job={data} onChanged={() => { void mutate(); onChanged(); }} />}
    </section>
  );
}

/**
 * One job on any tab: facts, per-profile resumes, the current step's actions and, once a resume exists, manual
 * cover letter and application questions. The table's handlers do the step actions; the applied status is read-only
 * (Bid Track records it).
 */
export default function JobSidePanel({ rowId, step, minMatch, onClose, onTailor, onDownload, onHide, onChanged }: {
  rowId: string;
  step: JobsStep;
  minMatch: number;
  onClose: () => void;
  onTailor: (rowIds: string[]) => void;
  onDownload: (rowIds: string[]) => void;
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
  const jd = edit?.rowId === rowId ? edit.text : (data?.jdText ?? '');
  const dirty = !!data && jd !== (data.jdText ?? '');
  const profiles = row?.profiles ?? [];
  const retailor = profiles.filter((p) => p.state === 'tailored' && !p.appliedAt);
  const withResume = profiles.filter(hasResume);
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

  const btn = 'btn text-sm';
  return (
    <SidePanel open title={row?.company ?? ''} subtitle={row?.title} onClose={onClose} dirty={dirty}
      footer={
        <>
          {step === 'ready' && <button type="button" className={btn} disabled={tailoring} onClick={() => onTailor(rowIds)}>{tailoring ? 'Tailoring…' : 'Tailor'}</button>}
          {(step === 'tailored' || step === 'applied' || (step === 'ready' && hasPdf)) && <button type="button" className={btn} onClick={() => onDownload(rowIds)}>Download PDFs</button>}
          {(step === 'ready' || step === 'tailored') && <button type="button" className={btn} onClick={() => onHide(rowIds, true)}>Hide for me</button>}
          {step === 'hidden' && <button type="button" className={btn} onClick={() => onHide(rowIds, false)}>Unhide</button>}
        </>
      }>
      {!row ? <p role="status" className="text-sm text-muted">Loading…</p> : (
      <div className="space-y-5 text-sm">
        <section className="space-y-1">
          <p className="text-muted">{row.location}{row.postedDate ? ` · ${row.postedDate}` : ''}{row.topScore != null ? ` · Match ${row.topScore}` : ''}</p>
          <a className="link" href={safeHref(row.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
          {row.checks.length > 0 && <ul className="flex flex-wrap gap-1">{row.checks.map((c) => <li key={c} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{c}</li>)}</ul>}
        </section>

        <section className="space-y-2">
          <label htmlFor="jsp-desc" className="block text-xs font-medium text-muted">Description</label>
          <textarea id="jsp-desc" className="input w-full text-sm" rows={8} value={jd} disabled={!data}
            onChange={(e) => setEdit({ rowId, text: e.target.value })} />
          {dirty && (
            <div className="flex gap-2">
              <button type="button" className={btn} disabled={saving} onClick={() => void save(false)}>Save</button>
              {retailor.length > 0 && <button type="button" className="btn btn-primary text-sm" disabled={saving} onClick={() => void save(true)}>Save &amp; re-tailor</button>}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted">Profiles</h3>
          <ul className="space-y-2">
            {profiles.map((p) => (
              <li key={p.accountId} className="rounded border border-zinc-200 p-2 dark:border-zinc-700">
                <p>{chipText(p, minMatch)}</p>
                <p className="text-muted">{p.file ?? 'No resume yet'}</p>
                <p className="text-xs text-muted">{p.appliedAt ? `Applied ${relativeTime(p.appliedAt, Date.now())} via Bid Track` : 'Not applied yet'}</p>
              </li>
            ))}
          </ul>
        </section>

        {withResume.length > 0 && (
          <section className="space-y-4">
            <h3 className="text-xs font-medium text-muted">Application questions</h3>
            {withResume.map((p) => <ProfileQuestions key={p.accountId} p={p} onChanged={() => { void reloadRow(); onChanged(); }} />)}
          </section>
        )}
      </div>
      )}
    </SidePanel>
  );
}
