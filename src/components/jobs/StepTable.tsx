import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import {
  cancelJobApplyTailoring, getResumeJob, listAllJobRows, listJobRows, retryJobApplyRun, type JobApplyExportScope, setJobRowHidden,
  setJobRowsReady, tailorAllJobApplies, type JobRowItem, type JobRowsResult, type JobsStep,
} from '../../api/endpoints';
import { answersText } from '../interview/ApplicationQuestions';
import Pagination from '../Pagination';
import ActionMenu from '../ActionMenu';
import ConfirmDialog from '../ConfirmDialog';
import ExportSheetDialog from '../jobApplies/ExportSheetDialog';
import { saveResumesAcross } from '../jobApplies/download';
import { formatUsd } from '../../lib/modelCost';
import { notify, messageOf } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { dayLabel, scoringPoll } from '../../lib/jobsDay';
import { BulkBar } from '../jobScraper/ReviewTable';
import { APPROVE_SM, SKIP_SM, checksWarning, postedAge } from '../jobScraper/reviewFacts';
import ProfileChips from './ProfileChips';
import JobSidePanel, { canMark } from './JobSidePanel';
import type { DiscardGuard } from '../jobScraper/useDiscardGuard';

const EMPTY: Record<JobsStep, string> = {
  ready: 'Nothing needs tailoring right now.',
  tailored: 'Nothing to prepare yet. Jobs come here once a profile has a resume for them.',
  ready_to_apply: 'Nothing ready to apply. Mark jobs ready in Prepare.',
  applied: 'Nothing applied yet. Jobs show up here once Bid Track records an application.',
  hidden: 'Nothing hidden.',
};
const isTailoring = (r: JobRowItem) => r.profiles.some((p) => p.state === 'tailoring');
const MARK_CAP = 200; // the bulk endpoint's limit per request
const itemKey = (r: JobRowItem) => `${r.rowId}:${r.accountId ?? ''}`;
const s = (n: number) => (n === 1 ? '' : 's');
// Same words as Job Applies when the daily generation cap leaves nothing to queue.
const capped = (n: number) => `Daily limit reached · ${n} not queued`;

/** One call per run; one run failing doesn't stop the others. Throws the first error when every run failed. */
async function settle<T>(calls: Promise<T>[]) {
  const settled = await Promise.allSettled(calls);
  const ok = settled.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
  const bad = settled.flatMap((x) => (x.status === 'rejected' ? [x.reason as unknown] : []));
  if (bad.length && !ok.length) throw bad[0];
  return { ok, failed: bad.length, total: settled.length, reason: bad[0] };
}

/** Some runs failed: "Queued 1 of 2 runs · 1 failed: <why>" (true), else nothing (false). */
const partial = (r: { failed: number; total: number; reason: unknown }, verb: string) =>
  r.failed > 0 && !!notify.error(null, `${verb} ${r.total - r.failed} of ${r.total} runs · ${r.failed} failed: ${messageOf(r.reason, 'unknown error')}`);

const PAGE = 50; // All days scope
const POLL_CAP = 10 * 60_000; // All days: stop polling a run that looks stuck

/**
 * Steps 2 to 4 of a day, or of every day still kept (`day` "all": paged, with a Day column; each job's actions go to
 * its own day's run). Jobs with per-profile chips, row and bulk actions. Tailoring is the only AI action here and
 * never asks for cover letters.
 */
export default function StepTable({ day, runId, step, minMatch, modelCostUsd, onChanged, onCounts, profile = '', leading, dayLink, discard, filtered = !!profile, onClearFilters }: {
  /** A day, or "all". */
  day: string;
  /** The day's run (a day); in All days each job carries its own. */
  runId?: string;
  /** The API's step: `tailored` is Prepare; `ready_to_apply` lists one item per marked profile × job. */
  step: Exclude<JobsStep, 'hidden'>;
  /** Profile filter (an account id). */
  profile?: string;
  /** The profile filter's control, shown at the left of the toolbar. */
  leading?: ReactNode;
  /** All days: a job's Day link, which sets the Day filter (its click goes through the page's discard guard). */
  dayLink?: (day: string) => { to: string; onClick: (e: MouseEvent) => void };
  minMatch: number;
  /** Typical cost of tailoring one resume with the chosen model; null when unknown. */
  modelCostUsd: number | null;
  /** Counts on the tabs may have moved. */
  onChanged: () => void;
  /** Each response's counts (All days takes the tab pills from here). */
  onCounts?: (counts: Record<JobsStep, number>) => void;
  /** The page's unsaved-changes guard: the panel reports its unsaved work; another row, page or Hidden asks first. */
  discard?: DiscardGuard;
  /** A filter (profile, day) is on: the empty state says so and offers `onClearFilters`. */
  filtered?: boolean;
  onClearFilters?: () => void;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const view: JobsStep = showHidden ? 'hidden' : step;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ rowIds: string[]; queued: number; cap: number } | null>(null);
  const [exporting, setExporting] = useState<{ scope: JobApplyExportScope; runIds: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ rowId: string; runId?: string; accountId?: string } | null>(null);
  const openId = open?.rowId ?? null;
  const [pageNo, setPageNo] = useState(1);
  const all = day === 'all';
  const [stuck, setStuck] = useState(false); // All days: a page run kept scoring past POLL_CAP

  const { data, error, mutate } = useSWR<JobRowsResult>(['jobs-table', day, view, runId, profile, all ? pageNo : 0],
    () => (all ? listAllJobRows(view, { profile, page: pageNo, limit: PAGE }) : listJobRows(day, view, runId, { profile })), {
    revalidateOnFocus: false,
    refreshInterval: (d) => (d?.items.some(isTailoring) ? 5000 : stuck ? 0 : scoringPoll(d?.runStatus)),
  });
  // All days: the server says "running" only for runs of this page's jobs; stop after POLL_CAP and say so.
  const scoring = all && scoringPoll(data?.runStatus) > 0;
  useEffect(() => {
    if (!scoring) return setStuck(false);
    const t = window.setTimeout(() => setStuck(true), POLL_CAP);
    return () => window.clearTimeout(t);
  }, [scoring]);
  useEffect(() => { if (data) onCounts?.(data.counts); }, [data, onCounts]);
  // An action emptied the last page: go back one.
  useEffect(() => { if (all && data && !data.items.length && pageNo > 1) setPageNo((p) => p - 1); }, [all, data, pageNo]);
  const items = data?.items ?? [];
  // Ready to apply lists one item per marked profile × job; selection and keys are per item there.
  const perProfile = step === 'ready_to_apply' && !showHidden;
  const keyOf = (r: JobRowItem) => (perProfile ? itemKey(r) : r.rowId);
  const keys = items.map(keyOf);
  const ids = [...new Set(items.map((r) => r.rowId))];
  const pickedItems = items.filter((r) => selected.has(keyOf(r)));
  const picked = [...new Set(pickedItems.map((r) => r.rowId))];
  const hiddenCount = data?.counts.hidden ?? 0;
  const runOf = new Map(items.map((r) => [r.rowId, r.runId ?? runId]));
  if (open && !runOf.has(open.rowId)) runOf.set(open.rowId, open.runId ?? runId); // the panel's job may have left the tab
  /** The rows grouped by their run: [runId, rowIds][]. */
  const byRun = (rowIds: string[]) => {
    const m = new Map<string, string[]>();
    for (const id of rowIds) {
      const r = runOf.get(id);
      if (r) m.set(r, [...(m.get(r) ?? []), id]);
    }
    return [...m];
  };
  const runs = runId ? [runId] : [...new Set(items.map((r) => r.runId).filter((r): r is string => !!r))];
  // All days lists one page at a time: say so when there's more than this page.
  const onPage = all && (data?.pagination?.total ?? 0) > items.length ? ' on this page' : '';
  const sum = <T extends object>(rs: T[], k: keyof T) => rs.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const guard = (fn: () => void) => (discard ? discard.guard(fn) : fn());
  // Another job asks first; the same job at another profile keeps the panel (and its edits), so nothing to ask.
  const openRow = (o: { rowId: string; runId?: string; accountId?: string }) => (o.rowId === open?.rowId ? setOpen(o) : guard(() => setOpen(o)));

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
  /** Tailor (or count) per run; one run failing doesn't stop the others. Throws when every run failed. */
  const tailorRuns = (rowIds: string[], dryRun?: boolean) =>
    settle(byRun(rowIds).map(([id, ids]) => tailorAllJobApplies(id, dryRun ? { rowIds: ids, dryRun } : { rowIds: ids })));
  const tailor = (rowIds: string[]) => run(async () => {
    const r = await tailorRuns(rowIds);
    if (partial(r, 'Queued')) return;
    const queued = sum(r.ok, 'queued'), cap = sum(r.ok, 'skippedCap');
    if (queued) notify.success(`Tailoring ${queued} resume${s(queued)}${cap ? ` · ${cap} skipped (daily limit)` : ''}`);
    else notify.info(cap ? capped(cap) : 'Nothing to tailor');
  }, 'Could not start tailoring');
  const hide = (rowIds: string[], hidden: boolean) => run(() => Promise.all(rowIds.map((id) => setJobRowHidden(id, hidden))), 'Could not update the jobs');

  async function askTailorAll() {
    setBusy(true);
    try {
      const r = await tailorRuns(ids, true);
      partial(r, 'Counted');
      const queued = sum(r.ok, 'queued'), cap = sum(r.ok, 'skippedCap');
      if (queued) setConfirm({ rowIds: ids, queued, cap });
      else notify.info(cap ? capped(cap) : 'Nothing to tailor');
    } catch (e) {
      notify.error(e, 'Could not estimate tailoring');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (key: string) => setSelected((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  // Per job, only the profiles this tab shows: applied ones on Applied, the marked one on Ready to apply, the rest on Prepare.
  const profilesFor = (r: JobRowItem) => (step === 'applied' ? r.profiles.filter((p) => p.appliedAt) : r.profiles.filter((p) => !p.appliedAt));
  /** rowId → the profiles whose PDFs these items stand for. */
  const planOf = (its: JobRowItem[]) => {
    const m: Record<string, string[]> = {};
    for (const r of its) m[r.rowId] = [...new Set([...(m[r.rowId] ?? []), ...(perProfile && r.accountId ? [r.accountId] : profilesFor(r).map((p) => p.accountId))])];
    return m;
  };
  const savePlan = (plan: Record<string, string[]>) => void saveResumesAcross(byRun(Object.keys(plan)).map(([id, rows]) => ({
    runId: id, body: { rowProfiles: Object.fromEntries(rows.map((r) => [r, plan[r]])) } })));
  const download = (its: JobRowItem[]) => savePlan(planOf(its));
  // The panel: the job's PDFs as the tab shows them, or (`accountId`) just that profile's.
  const downloadRows = (rowIds: string[], accountId?: string) => (accountId
    ? savePlan(Object.fromEntries(rowIds.map((i) => [i, [accountId]])))
    : download(items.filter((r) => rowIds.includes(r.rowId))));
  /** Mark ready: every profile with a ready resume on these jobs, one call per run (chunked at the endpoint's cap). */
  const markReady = (rowIds: string[]) => run(async () => {
    const calls = byRun(rowIds).flatMap(([, runRows]) => {
      const pairs = items.filter((r) => runRows.includes(r.rowId)).flatMap((r) => profilesFor(r).filter(canMark).map((p) => ({ rowId: r.rowId, accountId: p.accountId })));
      // ponytail: >200 profile × job pairs in one run become several requests, counted as "runs" in a partial toast
      return Array.from({ length: Math.ceil(pairs.length / MARK_CAP) }, (_, i) => pairs.slice(i * MARK_CAP, (i + 1) * MARK_CAP));
    });
    if (!calls.length) return void notify.info('No resume on these jobs is ready to mark');
    const r = await settle(calls.map((c) => setJobRowsReady(c, true)));
    if (partial(r, 'Marked')) return;
    const done = sum(r.ok, 'updated'), skipped = sum(r.ok, 'skipped');
    notify.success(`Marked ${done} resume${s(done)} ready to apply${skipped ? ` · ${skipped} skipped` : ''}`);
  }, 'Could not mark ready');
  /** Undo ready for these items (one call per run). */
  const unready = (its: JobRowItem[]) => run(async () => {
    const r = await settle(byRun([...new Set(its.map((i) => i.rowId))]).map(([, rows]) =>
      setJobRowsReady(its.filter((i) => rows.includes(i.rowId) && i.accountId).map((i) => ({ rowId: i.rowId, accountId: i.accountId! })), false)));
    if (partial(r, 'Undid')) return;
    notify.success(`Moved ${its.length} back to Prepare`);
  }, 'Could not undo');
  const dayCell = (r: JobRowItem) => {
    const l = r.day ? dayLink?.(r.day) : undefined;
    return r.day && (l ? <Link className="link" to={l.to} onClick={l.onClick}>{dayLabel(r.day)}</Link> : dayLabel(r.day));
  };
  /**
   * Copy what applying needs (the item's resume record): its cover letter or its answers. Safari only allows a
   * clipboard write in the click itself, so the text goes in as a promise (ClipboardItem); writeText where missing.
   */
  async function copyKit(r: JobRowItem, what: 'letter' | 'answers') {
    const id = r.profiles[0]?.tailoredJobId;
    const none = what === 'letter' ? 'No cover letter yet' : 'No answers yet';
    const text = (async () => {
      const job = id ? await getResumeJob(id) : null;
      const t = what === 'letter' ? job?.coverLetterText ?? '' : answersText(job?.screeningPairs ?? []);
      if (!t) throw new Error(none);
      return t;
    })();
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      notify.success(what === 'letter' ? 'Cover letter copied' : 'Answers copied');
    } catch (e) {
      const empty = await text.then(() => false, (err: unknown) => err instanceof Error && err.message === none);
      if (empty) notify.info(none);
      else notify.error(e, 'Could not copy');
    }
  }
  // Each run exports only its own jobs of the scope.
  const openExport = () => setExporting({ scope: { rowProfiles: planOf(pickedItems), appliedOnly: step === 'applied' }, runIds: byRun(picked).map(([id]) => id) });
  const clear = () => setSelected(new Set());
  const switchHidden = (on: boolean) => guard(() => { setShowHidden(on); clear(); setOpen(null); });
  const allOn = keys.length > 0 && pickedItems.length === keys.length;
  const live = view !== 'hidden';
  // What a download takes: PDFs per item on Ready to apply, jobs elsewhere; label it so.
  const unit = (n: number) => (perProfile ? `PDF${s(n)}` : `job${s(n)}`);
  const total = perProfile ? items.length : ids.length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <div className="mr-auto flex flex-wrap items-center gap-3">
          {leading}
          {live
            ? (step === 'ready' || step === 'tailored') && hiddenCount > 0 && <button type="button" className="link text-[13px]" onClick={() => switchHidden(true)}>Hidden ({hiddenCount})</button>
            : <button type="button" className="link text-[13px]" onClick={() => switchHidden(false)}>← Back to list</button>}
        </div>
        {live && (
          <>
            {step === 'ready' && <ActionMenu label="More actions" className={SKIP_SM} items={[
              { label: `Cancel tailoring${onPage && ' for days on this page'}`, onSelect: () => void run(async () => {
                const r = await settle(runs.map((id) => cancelJobApplyTailoring(id)));
                if (partial(r, 'Cancelled')) return;
                const cancelled = sum(r.ok, 'cancelled');
                notify.success(cancelled ? `Cancelled ${cancelled} queued resume${s(cancelled)}` : 'Nothing was waiting in the queue');
              }, 'Could not cancel tailoring') },
              { label: `Retry failed${onPage && ' for days on this page'}`, onSelect: () => void run(async () => {
                const r = await settle(runs.map((id) => retryJobApplyRun(id)));
                if (partial(r, 'Retried')) return;
                const reset = sum(r.ok, 'reset');
                notify.success(reset ? `Reading ${reset} job${s(reset)} again` : 'No job failed to load');
              }, 'Could not retry') },
            ]} />}
            {step === 'ready'
              ? <button type="button" className={APPROVE_SM} disabled={busy || !ids.length} onClick={() => void askTailorAll()}>{onPage ? `Tailor ${ids.length}${onPage}` : `Tailor all ${ids.length}`}</button>
              : <button type="button" className={step === 'tailored' ? SKIP_SM : APPROVE_SM} disabled={!total} onClick={() => download(items)}>
                {onPage ? `Download ${total} ${unit(total)}${onPage}` : `Download all ${total} ${unit(total)}`}
              </button>}
          </>
        )}
      </div>
      {perProfile && <p className="text-[13px] text-muted">Applied is recorded automatically by Bid Track.</p>}
      {pickedItems.length > 0 && (
        <BulkBar count={pickedItems.length} onClear={clear}>
          {!live && <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => void hide(picked, false)}>Unhide {picked.length}</button>}
          {live && step === 'ready' && <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => void tailor(picked)}>Tailor {picked.length}</button>}
          {live && step === 'tailored' && <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => void markReady(picked)}>Mark ready ({picked.length})</button>}
          {live && step !== 'ready' && <button type="button" className={step === 'tailored' ? SKIP_SM : APPROVE_SM} onClick={() => download(pickedItems)}>Download {pickedItems.length}</button>}
          {live && step !== 'ready' && <button type="button" className={SKIP_SM} onClick={openExport}>Export to sheet</button>}
          {perProfile && <button type="button" className={SKIP_SM} disabled={busy} onClick={() => void unready(pickedItems)}>Undo ready ({pickedItems.length})</button>}
          {live && (step === 'ready' || step === 'tailored') && <button type="button" className={SKIP_SM} disabled={busy} onClick={() => void hide(picked, true)}>Hide for me</button>}
        </BulkBar>
      )}
      <div className="panel overflow-x-auto">
        {error && <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {messageOf(error, 'try again')}</p>}
        {!error && data && !items.length && (
          <p className="p-6 text-sm text-muted">
            {filtered ? <>No jobs match these filters. {onClearFilters && <button type="button" className="link" onClick={onClearFilters}>Clear filters</button>}</> : EMPTY[view]}
          </p>
        )}
        {items.length > 0 && (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs font-semibold text-muted dark:border-zinc-700">
                <th className="w-8 py-2.5 pl-4 pr-2">
                  <input type="checkbox" className="h-4 w-4" aria-label="Select all" checked={allOn} onChange={(e) => setSelected(new Set(e.target.checked ? keys : []))} />
                </th>
                <th className="px-2 py-2.5">Job</th>
                <th className="w-[70px] px-2 py-2.5">Match</th>
                <th className="w-[70px] px-2 py-2.5">Posted</th>
                {perProfile ? <><th className="px-2 py-2.5">Profile</th><th className="px-2 py-2.5">Resume</th></> : <th className="px-2 py-2.5">Resume per profile</th>}
                {all && <th className="w-[90px] px-2 py-2.5">Day</th>}
                <th className="py-2.5 pl-2 pr-4 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((r) => {
                const warning = checksWarning(r.checks);
                const p = perProfile ? r.profiles[0] : undefined;
                const score = p ? p.score : r.topScore;
                const openIt = () => openRow({ rowId: r.rowId, runId: r.runId, accountId: p?.accountId });
                const isOpen = r.rowId === openId && (!p || open?.accountId === p.accountId);
                return (
                  <tr key={keyOf(r)} tabIndex={0} className={`cursor-pointer align-top hover:bg-zinc-50 dark:hover:bg-zinc-800/40 ${isOpen ? 'bg-sky-50 dark:bg-sky-950/40' : ''}`}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input, label, select')) openIt(); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openIt(); }}>
                    <td className="w-8 py-3 pl-4 pr-2"><input type="checkbox" className="mt-0.5 h-4 w-4" aria-label={`Select ${r.company}${p ? ` for ${p.name}` : ''}`} checked={selected.has(keyOf(r))} onChange={() => toggle(keyOf(r))} /></td>
                    <td className="px-2 py-3">
                      <button type="button" className="text-left font-semibold text-strong hover:underline" aria-label={`${r.title || '(no title)'} at ${r.company}${p ? ` for ${p.name}` : ''}`} onClick={openIt}>{r.title || '(no title)'}</button>
                      <div className="mt-0.5 text-[13px] text-body">{[r.company, r.location].filter(Boolean).join(' · ')}</div>
                      {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{warning}</div>}
                    </td>
                    <td className="px-2 py-3 text-[13px]">
                      <span className={score != null && score >= minMatch ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-body'}>{score ?? '—'}</span>
                    </td>
                    <td className="px-2 py-3 text-[13px] text-muted">{postedAge(r.postedDate) || '—'}</td>
                    {p ? (
                      <>
                        <td className="px-2 py-3 text-[13px] text-body">{p.name}</td>
                        <td className="max-w-[200px] truncate px-2 py-3 text-[13px] text-muted">{p.file ?? '—'}</td>
                      </>
                    ) : (
                      <td className="px-2 py-3"><ProfileChips profiles={live ? profilesFor(r) : r.profiles} minMatch={minMatch} onPick={(accountId) => openRow({ rowId: r.rowId, runId: r.runId, accountId })} /></td>
                    )}
                    {all && <td className="whitespace-nowrap px-2 py-3 text-[13px]">{dayCell(r)}</td>}
                    <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">
                      {p ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <a className={SKIP_SM} href={safeHref(r.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>
                          <button type="button" className={APPROVE_SM} aria-label={`Download ${p.name} PDF`} onClick={() => savePlan({ [r.rowId]: [p.accountId] })}>PDF ↓</button>
                          {r.coverLetter
                            ? <button type="button" className={SKIP_SM} onClick={() => void copyKit(r, 'letter')}>Copy cover letter</button>
                            : <span className="px-1 text-[13px] text-muted">No cover letter yet</span>}
                          {r.answers !== 0
                            ? <button type="button" className={SKIP_SM} onClick={() => void copyKit(r, 'answers')}>Copy answers</button>
                            : <span className="px-1 text-[13px] text-muted">No answers yet</span>}
                          <button type="button" className="link px-1 text-[13px]" disabled={busy} onClick={() => void unready([r])}>Undo ready</button>
                        </span>
                      ) : live && (
                        <span className="inline-flex gap-1.5">
                          {step === 'tailored' && <a className={SKIP_SM} href={safeHref(r.url)} target="_blank" rel="noopener noreferrer">Open posting ↗</a>}
                          {step === 'ready'
                            ? <button type="button" className={APPROVE_SM} disabled={busy || isTailoring(r)} onClick={() => void tailor([r.rowId])}>{isTailoring(r) ? 'Tailoring…' : 'Tailor'}</button>
                            : <button type="button" className={step === 'tailored' ? SKIP_SM : APPROVE_SM} onClick={() => download([r])}>PDFs ↓</button>}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {stuck && <p role="status" className="text-[13px] text-muted">Still scoring some of these days — refresh the page to check again.</p>}
      {/* The open panel stays across pages (it loads its own job), so a page change loses nothing: no prompt. */}
      {all && <Pagination label="Jobs pages" info={data?.pagination} onPage={(p) => { setPageNo(p); clear(); }} />}
      <ConfirmDialog open={!!confirm} tone="default" title="Tailor all" confirmLabel="Yes, tailor" busy={busy}
        body={confirm && `Tailor ${confirm.queued} resume${s(confirm.queued)} for ${confirm.rowIds.length} job${s(confirm.rowIds.length)}${modelCostUsd == null ? '' : ` · about ${formatUsd(modelCostUsd * confirm.queued)}`}${confirm.cap ? ` · ${confirm.cap} not queued (daily limit)` : ''}`}
        onCancel={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void tailor(c.rowIds); }} />
      {openId && (
        <JobSidePanel rowId={openId} focusAccountId={open?.accountId} step={view} minMatch={minMatch} onClose={() => setOpen(null)}
          onTailor={(rowIds) => void tailor(rowIds)} onDownload={downloadRows} onHide={(rowIds, h) => void hide(rowIds, h)}
          onChanged={() => { void mutate(); onChanged(); }} onDirty={discard?.onDirty} />
      )}
      <ExportSheetDialog open={!!exporting} scope={exporting?.scope} runId={exporting?.runIds ?? []} onClose={() => setExporting(null)} onExported={() => { void mutate(); onChanged(); }} />
    </div>
  );
}
