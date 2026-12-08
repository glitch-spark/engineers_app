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
import { BulkBar } from '../jobScraper/ReviewTable';
import { APPROVE_SM, SKIP_SM, checksWarning, postedAge } from '../jobScraper/reviewFacts';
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
  const clear = () => setSelected(new Set());
  const switchHidden = (on: boolean) => { setShowHidden(on); clear(); };
  const allOn = ids.length > 0 && picked.length === ids.length;
  const live = view !== 'hidden';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        {live ? (
          <>
            {step !== 'applied' && hiddenCount > 0 && <button type="button" className="link mr-auto text-[13px]" onClick={() => switchHidden(true)}>Hidden ({hiddenCount})</button>}
            {step === 'ready' && <ActionMenu label="More actions" className={SKIP_SM} items={[
              { label: 'Cancel tailoring', onSelect: () => void run(async () => {
                const { cancelled } = await cancelJobApplyTailoring(runId);
                notify.success(cancelled ? `Cancelled ${cancelled} queued resume${s(cancelled)}` : 'Nothing was waiting in the queue');
              }, 'Could not cancel tailoring') },
              { label: 'Retry failed', onSelect: () => void run(async () => {
                const { reset } = await retryJobApplyRun(runId);
                notify.success(reset ? `Reading ${reset} job${s(reset)} again` : 'No job failed to load');
              }, 'Could not retry') },
            ]} />}
            {step === 'ready'
              ? <button type="button" className={APPROVE_SM} disabled={busy || !ids.length} onClick={() => void askTailorAll()}>Tailor all {ids.length}</button>
              : <button type="button" className={APPROVE_SM} disabled={!ids.length} onClick={() => download(ids)}>Download all {ids.length}</button>}
          </>
        ) : <button type="button" className="link mr-auto text-[13px]" onClick={() => switchHidden(false)}>← Back to list</button>}
      </div>
      {picked.length > 0 && (
        <BulkBar count={picked.length} onClear={clear}>
          {!live && <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => void hide(picked, false)}>Unhide {picked.length}</button>}
          {live && step === 'ready' && <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => void tailor(picked)}>Tailor {picked.length}</button>}
          {live && step !== 'ready' && <button type="button" className={APPROVE_SM} onClick={() => download(picked)}>Download {picked.length}</button>}
          {live && step !== 'ready' && <button type="button" className={SKIP_SM} onClick={openExport}>Export to sheet</button>}
          {live && step !== 'applied' && <button type="button" className={SKIP_SM} disabled={busy} onClick={() => void hide(picked, true)}>Hide for me</button>}
        </BulkBar>
      )}
      <div className="panel overflow-x-auto">
        {error && <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {messageOf(error, 'try again')}</p>}
        {!error && data && !items.length && <p className="p-6 text-sm text-muted">{EMPTY[view]}</p>}
        {items.length > 0 && (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs font-semibold text-muted dark:border-zinc-700">
                <th className="w-8 py-2.5 pl-4 pr-2">
                  <input type="checkbox" className="h-4 w-4" aria-label="Select all" checked={allOn} onChange={(e) => setSelected(new Set(e.target.checked ? ids : []))} />
                </th>
                <th className="px-2 py-2.5">Job</th>
                <th className="w-[70px] px-2 py-2.5">Match</th>
                <th className="w-[70px] px-2 py-2.5">Posted</th>
                <th className="px-2 py-2.5">Resume per profile</th>
                <th className="py-2.5 pl-2 pr-4 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((r) => {
                const warning = checksWarning(r.checks);
                return (
                  <tr key={r.rowId} className={`align-top ${r.rowId === openId ? 'bg-sky-50 dark:bg-sky-950/40' : ''}`}>
                    <td className="w-8 py-3 pl-4 pr-2"><input type="checkbox" className="mt-0.5 h-4 w-4" aria-label={`Select ${r.company}`} checked={selected.has(r.rowId)} onChange={() => toggle(r.rowId)} /></td>
                    <td className="px-2 py-3">
                      <button type="button" className="text-left font-semibold text-strong hover:underline" aria-label={`${r.title || '(no title)'} at ${r.company}`} onClick={() => setOpenId(r.rowId)}>{r.title || '(no title)'}</button>
                      <div className="mt-0.5 text-[13px] text-body">{[r.company, r.location].filter(Boolean).join(' · ')}</div>
                      {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{warning}</div>}
                    </td>
                    <td className="px-2 py-3 text-[13px]">
                      <span className={r.topScore != null && r.topScore >= minMatch ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-body'}>{r.topScore ?? '—'}</span>
                    </td>
                    <td className="px-2 py-3 text-[13px] text-muted">{postedAge(r.postedDate) || '—'}</td>
                    <td className="px-2 py-3"><ProfileChips profiles={live ? profilesFor(r) : r.profiles} minMatch={minMatch} /></td>
                    <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">
                      {live && <span className="inline-flex gap-1.5">
                        {step === 'tailored' && <a className={SKIP_SM} href={safeHref(r.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>}
                        {step === 'ready'
                          ? <button type="button" className={APPROVE_SM} disabled={busy || isTailoring(r)} onClick={() => void tailor([r.rowId])}>{isTailoring(r) ? 'Tailoring…' : 'Tailor'}</button>
                          : <button type="button" className={APPROVE_SM} onClick={() => download([r.rowId])}>PDFs ↓</button>}
                      </span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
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
