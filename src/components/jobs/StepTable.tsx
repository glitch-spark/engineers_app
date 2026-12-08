import { useState } from 'react';
import useSWR from 'swr';
import {
  cancelJobApplyTailoring, listJobRows, retryJobApplyRun, type JobApplyExportScope, setJobRowHidden, tailorAllJobApplies, type JobRowItem, type JobsStep,
} from '../../api/endpoints';
import ActionMenu from '../ActionMenu';
import ConfirmDialog from '../ConfirmDialog';
import ExportSheetDialog from '../jobApplies/ExportSheetDialog';
import { saveResumes } from '../jobApplies/download';
import { formatUsd } from '../../lib/modelCost';
import { notify, messageOf } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { scoringPoll } from '../../lib/jobsDay';
import ProfileChips from './ProfileChips';
import JobSidePanel from './JobSidePanel';

const EMPTY: Record<'ready' | 'tailored' | 'applied' | 'hidden', string> = {
  ready: 'Nothing needs tailoring right now.',
  tailored: 'No resumes ready yet.',
  applied: 'Nothing applied yet. Jobs show up here once Bid Track records an application.',
  hidden: 'Nothing hidden.',
};
const isTailoring = (r: JobRowItem) => r.profiles.some((p) => p.state === 'tailoring');
const s = (n: number) => (n === 1 ? '' : 's');
// Same words as Job Applies when the daily generation cap leaves nothing to queue.
const capped = (n: number) => `Daily limit reached · ${n} not queued`;

/**
 * Steps 2 to 4 of a day: jobs with per-profile chips, row and bulk actions. Tailoring is the only AI action here
 * and never asks for cover letters.
 */
export default function StepTable({ day, runId, step, minMatch, modelCostUsd, onChanged }: {
  day: string;
  runId: string;
  step: 'ready' | 'tailored' | 'applied';
  minMatch: number;
  /** Typical cost of tailoring one resume with the chosen model; null when unknown. */
  modelCostUsd: number | null;
  /** Counts on the tabs may have moved. */
  onChanged: () => void;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const view: JobsStep = showHidden ? 'hidden' : step;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ rowIds: string[]; queued: number; cap: number } | null>(null);
  const [exporting, setExporting] = useState<JobApplyExportScope | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, error, mutate } = useSWR(['jobs-table', day, view, runId], () => listJobRows(day, view, runId), {
    revalidateOnFocus: false,
    refreshInterval: (d) => (d?.items.some(isTailoring) ? 5000 : scoringPoll(d?.runStatus)),
  });
  const items = data?.items ?? [];
  const ids = items.map((r) => r.rowId);
  const picked = ids.filter((id) => selected.has(id));
  const hiddenCount = data?.counts.hidden ?? 0;

  async function run(fn: () => Promise<unknown>, fail: string) {
    setBusy(true);
    try {
      await fn();
      setSelected(new Set());
      await mutate();
      onChanged();
    } catch (e) {
      notify.error(e, fail);
    } finally {
      setBusy(false);
    }
  }
  const tailor = (rowIds: string[]) => run(async () => {
    const r = await tailorAllJobApplies(runId, { rowIds });
    if (r.queued) notify.success(`Tailoring ${r.queued} resume${s(r.queued)}${r.skippedCap ? ` · ${r.skippedCap} skipped (daily limit)` : ''}`);
    else notify.info(r.skippedCap ? capped(r.skippedCap) : 'Nothing to tailor');
  }, 'Could not start tailoring');
  const hide = (rowIds: string[], hidden: boolean) => run(() => Promise.all(rowIds.map((id) => setJobRowHidden(id, hidden))), 'Could not update the jobs');

  async function askTailorAll() {
    setBusy(true);
    try {
      const r = await tailorAllJobApplies(runId, { rowIds: ids, dryRun: true });
      if (r.queued) setConfirm({ rowIds: ids, queued: r.queued, cap: r.skippedCap });
      else notify.info(r.skippedCap ? capped(r.skippedCap) : 'Nothing to tailor');
    } catch (e) {
      notify.error(e, 'Could not estimate tailoring');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) => setSelected((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const profilesFor = (r: JobRowItem) => (step === 'applied' ? r.profiles.filter((p) => p.appliedAt) : r.profiles.filter((p) => !p.appliedAt));
  // Per job, only the profiles this tab shows: applied ones on Applied, the rest on Resumes ready.
  const rowProfiles = (rowIds: string[]) => Object.fromEntries(items.filter((r) => rowIds.includes(r.rowId)).map((r) => [r.rowId, profilesFor(r).map((p) => p.accountId)]));
  const download = (rowIds: string[]) => void saveResumes(runId, { rowProfiles: rowProfiles(rowIds) });
  const openExport = () => { const scope = { rowProfiles: rowProfiles(picked), appliedOnly: step === 'applied' }; setExporting(scope); };
  const btn = 'btn text-sm';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">{picked.length} selected</span>
        <span className="flex flex-wrap gap-2">
          {view === 'hidden' ? (
            <>
              <button type="button" className={btn} disabled={busy || !picked.length} onClick={() => void hide(picked, false)}>Unhide {picked.length}</button>
              <button type="button" className={btn} onClick={() => { setShowHidden(false); setSelected(new Set()); }}>← Back to list</button>
            </>
          ) : (
            <>
              {step !== 'applied' && <button type="button" className={btn} disabled={busy || !picked.length} onClick={() => void hide(picked, true)}>Hide for me</button>}
              {step === 'ready' && <button type="button" className={btn} disabled={busy || !picked.length} onClick={() => void tailor(picked)}>Tailor {picked.length}</button>}
              {step !== 'ready' && <button type="button" className={btn} disabled={!picked.length} onClick={openExport}>Export to sheet</button>}
              {step !== 'ready' && <button type="button" className={btn} disabled={!picked.length} onClick={() => download(picked)}>Download {picked.length}</button>}
              {step === 'ready' && <button type="button" className="btn btn-primary text-sm" disabled={busy || !ids.length} onClick={() => void askTailorAll()}>Tailor all {ids.length}</button>}
              {step === 'ready' && <ActionMenu label="More actions" className="btn text-sm" items={[
                { label: 'Cancel tailoring', onSelect: () => void run(async () => {
                  const { cancelled } = await cancelJobApplyTailoring(runId);
                  notify.success(cancelled ? `Cancelled ${cancelled} queued resume${s(cancelled)}` : 'Nothing was waiting in the queue');
                }, 'Could not cancel tailoring') },
                { label: 'Retry failed', onSelect: () => void run(async () => {
                  const { reset } = await retryJobApplyRun(runId);
                  notify.success(reset ? `Reading ${reset} job${s(reset)} again` : 'No job failed to load');
                }, 'Could not retry') },
              ]} />}
              {step !== 'ready' && <button type="button" className="btn btn-primary text-sm" disabled={!ids.length} onClick={() => download(ids)}>Download all {ids.length}</button>}
            </>
          )}
        </span>
      </div>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {messageOf(error, 'try again')}</p>}
      {!error && data && !items.length && <p className="text-sm text-muted">{EMPTY[view]}</p>}
      {items.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-muted">
              <th className="w-8" />
              <th>Job</th><th>Location</th><th>Posted</th><th>Match</th><th>Resume per profile</th><th />
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.rowId} className="border-t border-zinc-200 align-top dark:border-zinc-700">
                <td><input type="checkbox" aria-label={`Select ${r.company}`} checked={selected.has(r.rowId)} onChange={() => toggle(r.rowId)} /></td>
                <td><button type="button" className="text-left" aria-label={`Open ${r.company}`} onClick={() => setOpenId(r.rowId)}><span className="font-medium">{r.company}</span><span className="block text-muted">{r.title}</span></button></td>
                <td>{r.location}</td>
                <td>{r.postedDate ?? ''}</td>
                <td>{r.topScore ?? ''}</td>
                <td><ProfileChips profiles={view === 'hidden' ? r.profiles : profilesFor(r)} minMatch={minMatch} /></td>
                <td className="whitespace-nowrap text-right">
                  {view !== 'hidden' && step === 'ready' && (isTailoring(r)
                    ? <button type="button" className={btn} disabled>Tailoring…</button>
                    : <button type="button" className={btn} disabled={busy} onClick={() => void tailor([r.rowId])}>Tailor</button>)}
                  {view !== 'hidden' && step !== 'ready' && <button type="button" className={btn} onClick={() => download([r.rowId])}>PDFs ↓</button>}
                  {view !== 'hidden' && step === 'tailored' && <a className="link ml-2 text-sm" href={safeHref(r.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {view !== 'hidden' && step !== 'applied' && hiddenCount > 0 && (
        <button type="button" className="link text-sm" onClick={() => { setShowHidden(true); setSelected(new Set()); }}>Hidden ({hiddenCount})</button>
      )}
      <ConfirmDialog open={!!confirm} tone="default" title="Tailor all" confirmLabel="Yes, tailor" busy={busy}
        body={confirm && `Tailor ${confirm.queued} resume${s(confirm.queued)} for ${confirm.rowIds.length} job${s(confirm.rowIds.length)}${modelCostUsd == null ? '' : ` · about ${formatUsd(modelCostUsd * confirm.queued)}`}${confirm.cap ? ` · ${confirm.cap} not queued (daily limit)` : ''}`}
        onCancel={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void tailor(c.rowIds); }} />
      {openId && (
        <JobSidePanel rowId={openId} step={view} minMatch={minMatch} onClose={() => setOpenId(null)}
          onTailor={(rowIds) => void tailor(rowIds)} onDownload={download} onHide={(rowIds, h) => void hide(rowIds, h)}
          onChanged={() => { void mutate(); onChanged(); }} />
      )}
      <ExportSheetDialog open={!!exporting} scope={exporting ?? undefined} runId={runId} onClose={() => setExporting(null)} onExported={() => { void mutate(); onChanged(); }} />
    </div>
  );
}
