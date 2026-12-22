import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { ArrowLeft, Check, Download } from 'lucide-react';
import {
  cancelJobApplyTailoring, getResumeJob, listJobRows, retryJobApplyRun, type JobApplyExportScope, moveJobRowsToReview, setJobRowHidden,
  setJobRowsReady, tailorAllJobApplies, type JobRowItem, type JobRowsResult, type JobsStep, type ModelOption,
} from '../../api/endpoints';
import { answersText } from '../interview/ApplicationQuestions';
import ActionMenu from '../ActionMenu';
import Button from '../Button';
import Select from '../Select';
import Spinner from '../Spinner';
import { EmptyState, ErrorState, TableStateRow } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import ExportSheetDialog from '../jobApplies/ExportSheetDialog';
import { saveResumesAcross } from '../jobApplies/download';
import { formatUsd } from '../../lib/modelCost';
import { notify, messageOf } from '../../lib/notify';
import { scoringPoll } from '../../lib/jobsDay';
import { BulkBar } from '../jobScraper/ReviewTable';
import { checksWarning, postedAge } from '../jobScraper/reviewFacts';
import ProfileChips from './ProfileChips';
import CompanyLine, { ManualTag } from './CompanyLine';
import { JobTitle } from './openPostings';
import JobSidePanel, { canMark } from './JobSidePanel';
import { usePendingKeys } from './usePendingKeys';
import type { DiscardGuard } from '../jobScraper/useDiscardGuard';
import { safeHref } from '../../lib/safeHref';

const EMPTY: Record<JobsStep, { title: string; description?: string }> = {
  ready: { title: 'Nothing to tailor right now' },
  tailored: { title: 'Nothing to prepare yet', description: 'Jobs come here once a profile has a resume for them.' },
  ready_to_apply: { title: 'Nothing to apply yet', description: 'Mark jobs ready in To prepare.' },
  applied: { title: 'Nothing applied yet', description: 'Jobs show up here once Bid Track records an application.' },
  hidden: { title: 'Nothing hidden' },
};
const isTailoring = (r: JobRowItem) => r.profiles.some((p) => p.state === 'tailoring');
const MARK_CAP = 200; // the bulk endpoint's limit per request
const itemKey = (r: JobRowItem) => `${r.rowId}:${r.accountId ?? ''}`;
const s = (n: number) => (n === 1 ? '' : 's');
// Same words as Job Applies when the daily generation cap leaves nothing to queue.
const capped = (n: number) => `Daily limit reached · ${n} not queued`;
/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';
const ICON = 'h-3.5 w-3.5';

export interface ResumeModelPick { options: ModelOption[]; value: string; onChange: (id: string) => void }

/** One call per run; one run failing doesn't stop the others. Throws the first error when every run failed. */
async function settle<T>(calls: Promise<T>[]) {
  const settled = await Promise.allSettled(calls);
  const ok = settled.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
  const bad = settled.flatMap((x) => (x.status === 'rejected' ? [x.reason as unknown] : []));
  if (bad.length && !ok.length) throw bad[0];
  return { ok, failed: bad.length, total: settled.length, reason: bad[0] };
}

/** Some runs failed: "Queued 1 of 2 runs · 1 failed: <why>" (true), else nothing (false). */
const partial = (r: { failed: number; total: number; reason: unknown }, verb: string, unit = 'run') =>
  r.failed > 0 && !!notify.error(null, `${verb} ${r.total - r.failed} of ${r.total} ${unit}${s(r.total)} · ${r.failed} failed: ${messageOf(r.reason, 'unknown error')}`);

/**
 * Steps 2 to 4 of a day. Jobs with per-profile chips, row and bulk actions. Tailoring is the only AI action here and
 * never asks for cover letters.
 *
 * One table action runs at a time (`busy` names it: `tailor:<rowId>`, `bulk-mark`, …): the pressed button spins with
 * an "…ing" label and the others wait. Downloads and copies are per button (`usePendingKeys`). A row opens its job in
 * the side panel through a real button stretched over the row; the title, checkbox, chips and actions sit above it.
 */
export default function StepTable({ day, runId, step, minMatch, resumeModel, onChanged, onCounts, profile = '', leading, discard, filtered = !!profile, onClearFilters }: {
  /** The day. */
  day: string;
  /** The day's run; else each job carries its own. */
  runId?: string;
  /** The API's step: `tailored` is To prepare; `ready_to_apply` lists one item per marked profile × job. */
  step: Exclude<JobsStep, 'hidden'>;
  /** Profile filter (an account id). */
  profile?: string;
  /** The profile filter's control, shown at the left of the toolbar. */
  leading?: ReactNode;
  minMatch: number;
  /** The model every tailor action here uses, and its picker beside Tailor all. No options: the server's default. */
  resumeModel: ResumeModelPick;
  /** Counts on the tabs may have moved. */
  onChanged: () => void;
  /** Each response's counts (the tab pills take them from here). */
  onCounts?: (counts: Record<JobsStep, number>) => void;
  /** The page's unsaved-changes guard: the panel reports its unsaved work; another row, page or Hidden asks first. */
  discard?: DiscardGuard;
  /** A filter (profile, day) is on: the empty state says so and offers `onClearFilters`. */
  filtered?: boolean;
  onClearFilters?: () => void;
}) {
  const id = useId();
  const [showHidden, setShowHidden] = useState(false);
  const view: JobsStep = showHidden ? 'hidden' : step;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<{ rowId: string; runId?: string; accountId?: string } | null>(null);
  // The selection and the open job belong to one day + tab + profile (its URLs come from the loaded items): drop them
  // when those change (a profile change asks the page's discard guard first).
  const viewKey = `${day}|${view}|${runId ?? ''}|${profile}`;
  const [selFor, setSelFor] = useState(viewKey);
  if (selFor !== viewKey) { setSelFor(viewKey); setSelected(new Set()); setOpen(null); }
  const [exporting, setExporting] = useState<{ scope: JobApplyExportScope; runIds: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const downloads = usePendingKeys();
  const copies = usePendingKeys();
  const [ask, confirmDialog] = useConfirmDialog();
  const openId = open?.rowId ?? null;
  const model = resumeModel.options.find((m) => m.id === resumeModel.value);

  // Each response carries the view it answers, so rows kept from the previous view (keepPreviousData) read as stale.
  const { data, error, mutate, isValidating } = useSWR<JobRowsResult & { viewKey: string }>(['jobs-table', day, view, runId, profile],
    () => listJobRows(day, view, runId, { profile }).then((r) => ({ ...r, viewKey })), {
    revalidateOnFocus: false,
    keepPreviousData: true,
    // others' To review edits land on these rows directly: a slow poll shows them without a reload
    refreshInterval: (d) => (d?.items.some(isTailoring) ? 5000 : scoringPoll(d?.runStatus) || 30_000),
  });
  const fresh = !!data && data.viewKey === viewKey;
  const stale = !!data && !fresh && !error; // the previous view's rows, dimmed, while this one loads
  useEffect(() => { if (data && fresh) onCounts?.(data.counts); }, [data, fresh, onCounts]);
  const items = data && !(error && !fresh) ? data.items : [];
  // To apply lists one item per marked profile × job; selection and keys are per item there.
  const perProfile = step === 'ready_to_apply' && !showHidden;
  const keyOf = (r: JobRowItem) => (perProfile ? itemKey(r) : r.rowId);
  const keys = items.map(keyOf);
  const ids = [...new Set(items.map((r) => r.rowId))];
  const pickedItems = items.filter((r) => selected.has(keyOf(r)));
  const picked = [...new Set(pickedItems.map((r) => r.rowId))];
  const hiddenCount = data?.counts.hidden ?? 0;
  const urlOf = new Map(items.map((r) => [r.rowId, r.url]));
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
  const sum = <T extends object>(rs: T[], k: keyof T) => rs.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const guard = (fn: () => void) => (discard ? discard.guard(fn) : fn());
  // Another job asks first; the same job at another profile keeps the panel (and its edits), so nothing to ask.
  const openRow = (o: { rowId: string; runId?: string; accountId?: string }) => (o.rowId === open?.rowId ? setOpen(o) : guard(() => setOpen(o)));

  /** One table action at a time: `key` names it for the pressed button's busy state; a second click is ignored. */
  async function run(key: string, fn: () => Promise<unknown>, fail: string) {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try {
      await fn();
      setSelected(new Set());
      await mutate();
      onChanged();
    } catch (e) {
      notify.error(e, fail);
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }
  /** Tailor (or count) per run; one run failing doesn't stop the others. Throws when every run failed. */
  const tailorRuns = (rowIds: string[], dryRun?: boolean) =>
    settle(byRun(rowIds).map(([id, ids]) => tailorAllJobApplies(id, { rowIds: ids, ...(dryRun && { dryRun }), ...(model && { resumeModel: model.id }) })));
  const reportTailor = (r: Awaited<ReturnType<typeof tailorRuns>>) => {
    if (partial(r, 'Queued')) return;
    const queued = sum(r.ok, 'queued'), cap = sum(r.ok, 'skippedCap');
    if (queued) notify.success(`Tailoring ${queued} resume${s(queued)}${cap ? ` · ${cap} skipped (daily limit)` : ''}`);
    else notify.info(cap ? capped(cap) : 'Nothing to tailor');
  };
  const tailor = (rowIds: string[], key: string) => run(key, async () => reportTailor(await tailorRuns(rowIds)), "Couldn't start tailoring");
  const hide = (rowIds: string[], hidden: boolean, key: string) => run(key, async () => {
    const r = await settle(rowIds.map((id) => setJobRowHidden(id, hidden)));
    if (open && rowIds.includes(open.rowId)) setOpen(null); // the job left this list
    partial(r, hidden ? 'Hid' : 'Unhid', 'job');
  }, "Couldn't update the jobs");
  const moveToReview = (rowIds: string[], key: string) => run(key, async () => {
    const r = await moveJobRowsToReview(rowIds);
    if (open && rowIds.includes(open.rowId)) setOpen(null);
    if (r.moved) notify.success(`Moved ${r.moved} to To review${r.skipped ? ` · ${r.skipped} kept (already tailored, applied or ready)` : ''}`);
    else notify.info('Nothing moved: these jobs are already tailored, applied or ready');
  }, "Couldn't move the jobs");

  /** Count first; the confirm stays open with a busy button until tailoring has started, and shows a failure. */
  async function askTailorAll() {
    if (busyRef.current) return;
    busyRef.current = 'count';
    setBusy('count');
    let counted: { queued: number; cap: number } | null = null;
    try {
      const r = await tailorRuns(ids, true);
      partial(r, 'Counted');
      const queued = sum(r.ok, 'queued'), cap = sum(r.ok, 'skippedCap');
      if (queued) counted = { queued, cap };
      else notify.info(cap ? capped(cap) : 'Nothing to tailor');
    } catch (e) {
      notify.error(e, "Couldn't estimate tailoring");
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
    if (!counted) return;
    const rowIds = ids;
    const { queued, cap } = counted;
    await ask({
      title: 'Tailor all',
      tone: 'default',
      body: `Tailor ${queued} resume${s(queued)} for ${rowIds.length} job${s(rowIds.length)}${model ? ` with ${model.label}` : ''}${model?.estCostUsd == null ? '' : ` · about ${formatUsd(model.estCostUsd * queued)}`}${cap ? ` · ${cap} not queued (daily limit)` : ''}`,
      confirmLabel: `Tailor ${queued} resume${s(queued)}`,
      action: async () => {
        busyRef.current = 'tailor-all';
        setBusy('tailor-all');
        try {
          reportTailor(await tailorRuns(rowIds)); // every run failing throws: the dialog stays open and says why
          setSelected(new Set());
          await mutate();
          onChanged();
        } finally {
          busyRef.current = null;
          setBusy(null);
        }
      },
    });
  }

  const toggle = (key: string) => setSelected((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  // Per job, only the profiles this tab shows: applied ones on Applied, the marked one on To apply, the rest on To prepare.
  const profilesFor = (r: JobRowItem) => (step === 'applied' ? r.profiles.filter((p) => p.appliedAt) : r.profiles.filter((p) => !p.appliedAt));
  /** rowId → the profiles whose PDFs these items stand for. */
  const planOf = (its: JobRowItem[]) => {
    const m: Record<string, string[]> = {};
    for (const r of its) m[r.rowId] = [...new Set([...(m[r.rowId] ?? []), ...(perProfile && r.accountId ? [r.accountId] : profilesFor(r).map((p) => p.accountId))])];
    return m;
  };
  /** A download (folder picker or zip, many PDFs): busy under `key` until it is done, so a second click starts nothing. */
  const savePlan = (key: string, plan: Record<string, string[]>) => downloads.start(key, () => saveResumesAcross(byRun(Object.keys(plan)).map(([id, rows]) => ({
    runId: id, body: { rowProfiles: Object.fromEntries(rows.map((r) => [r, plan[r]])) } }))));
  const download = (key: string, its: JobRowItem[]) => savePlan(key, planOf(its));
  // The panel: the job's PDFs as the tab shows them (the row's key), or (`accountId`) just that profile's.
  const downloadRows = (rowIds: string[], accountId?: string) => (accountId
    ? savePlan(`pdf:${rowIds[0]}:${accountId}`, Object.fromEntries(rowIds.map((i) => [i, [accountId]])))
    : download(`job:${rowIds.join(',')}`, items.filter((r) => rowIds.includes(r.rowId))));
  /** Mark ready: every profile with a ready resume on these jobs, one call per run (chunked at the endpoint's cap). */
  const markReady = (rowIds: string[]) => run('bulk-mark', async () => {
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
  }, "Couldn't mark ready");
  /** Undo ready for these items (one call per run). */
  const unready = (its: JobRowItem[], key: string) => run(key, async () => {
    const r = await settle(byRun([...new Set(its.map((i) => i.rowId))]).map(([, rows]) =>
      setJobRowsReady(its.filter((i) => rows.includes(i.rowId) && i.accountId).map((i) => ({ rowId: i.rowId, accountId: i.accountId! })), false)));
    if (partial(r, 'Undid')) return;
    notify.success(`Moved ${its.length} back to To prepare`);
  }, "Couldn't undo");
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
      else notify.error(e, "Couldn't copy");
    }
  }
  /** Copying fetches the resume first: busy under its own key, so a second click fetches nothing. */
  const copy = (r: JobRowItem, what: 'letter' | 'answers') => void copies.start(`${keyOf(r)}:${what}`, () => copyKit(r, what));
  // Each run exports only its own jobs of the scope.
  const openExport = () => setExporting({ scope: { rowProfiles: planOf(pickedItems), appliedOnly: step === 'applied' }, runIds: byRun(picked).map(([id]) => id) });
  const clear = () => setSelected(new Set());
  const switchHidden = (on: boolean) => guard(() => { setShowHidden(on); clear(); setOpen(null); });
  const allOn = keys.length > 0 && pickedItems.length === keys.length;
  const someOn = pickedItems.length > 0 && !allOn;
  const live = view !== 'hidden';
  // What a download takes: PDFs per item on To apply, jobs elsewhere; label it so.
  const unit = (n: number) => (perProfile ? `PDF${s(n)}` : `job${s(n)}`);
  const total = perProfile ? items.length : ids.length;
  const working = busy !== null;
  const loaded = fresh; // this view's rows are in (a failed background poll keeps them, and their actions)
  // The table (header + rows, or skeleton rows) shows while loading and with rows; a failure or an empty list
  // shows its own state instead, so it is never squeezed into a wide scrolling table on a phone.
  const showTable = items.length > 0 || (!data && !error);
  const empty = EMPTY[view];
  // To apply: one column per action, so every row's buttons line up.
  const cols = perProfile ? 10 : 6;

  /** Cancel the queued tailoring of every run listed here: asked first, with the count; the dialog shows a failure. */
  const askCancelTailoring = () => {
    if (busyRef.current) return;
    const n = items.reduce((k, r) => k + r.profiles.filter((p) => p.state === 'tailoring').length, 0);
    return ask({
      title: 'Cancel tailoring?',
      body: `${n ? `${n} resume${s(n)} ${n === 1 ? 'is' : 'are'} tailoring on this list` : 'Nothing on this list is tailoring right now'}, across ${runs.length} run${s(runs.length)}. The queued ones are cancelled and won't count toward today's limit; ones already generating finish.`,
      confirmLabel: 'Cancel tailoring',
      busyLabel: 'Cancelling…',
      action: async () => {
        busyRef.current = 'cancel-tailoring';
        setBusy('cancel-tailoring');
        try {
          const r = await settle(runs.map((id) => cancelJobApplyTailoring(id))); // every run failing throws: the dialog says why
          if (!partial(r, 'Cancelled')) {
            const cancelled = sum(r.ok, 'cancelled');
            notify.success(cancelled ? `Cancelled ${cancelled} queued resume${s(cancelled)}` : 'Nothing was waiting in the queue');
          }
          await mutate();
          onChanged();
        } finally {
          busyRef.current = null;
          setBusy(null);
        }
      },
    });
  };

  const menuItem = (key: string, label: string, fn: () => Promise<unknown>, fail: string) => ({
    label, busy: busy === key, disabled: working && busy !== key, onSelect: () => void run(key, fn, fail),
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <div className="mr-auto flex flex-wrap items-center gap-3">
          {leading}
          {live
            ? (step === 'ready' || step === 'tailored') && hiddenCount > 0 && <button type="button" className="link text-sm" onClick={() => switchHidden(true)}>Hidden ({hiddenCount})</button>
            : <button type="button" className={`${LINK_BTN} text-sm`} onClick={() => switchHidden(false)}><ArrowLeft className={ICON} aria-hidden />Back to list</button>}
          {stale && <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted"><Spinner size="xs" className="text-sky-600 dark:text-sky-400" />Loading…</span>}
        </div>
        {live && loaded && (
          <>
            {step === 'ready' && <ActionMenu label="More actions" className="btn-outline btn-sm" items={[
              { label: 'Cancel tailoring', busy: busy === 'cancel-tailoring', disabled: working && busy !== 'cancel-tailoring', onSelect: () => void askCancelTailoring() },
              menuItem('retry-failed', 'Retry failed', async () => {
                const r = await settle(runs.map((id) => retryJobApplyRun(id)));
                if (partial(r, 'Retried')) return;
                const reset = sum(r.ok, 'reset');
                notify.success(reset ? `Reading ${reset} job${s(reset)} again` : 'No job failed to load');
              }, "Couldn't retry"),
            ]} />}
            {step === 'ready'
              ? ids.length > 0 && (
                <>
                  <div className="flex min-w-0 items-center gap-2">
                    <label htmlFor={`${id}-model`} className="whitespace-nowrap text-sm text-muted">Resume model</label>
                    <div className="w-56 min-w-0">
                      <Select id={`${id}-model`} className="rounded-lg py-1.5 pl-2 pr-7 text-xs" value={model?.id ?? ''} onChange={resumeModel.onChange}
                        placeholder={model ? undefined : 'Default model'} disabled={working || !model}
                        options={resumeModel.options.map((m) => ({ value: m.id, label: `${m.label}${m.isDefault ? ' (default)' : ''}` }))} />
                    </div>
                  </div>
                  <Button variant="success" size="sm" busy={busy === 'count'} busyLabel="Counting…" disabled={working} onClick={() => void askTailorAll()}>
                    Tailor all {ids.length}
                  </Button>
                </>
              )
              : total > 0 && (
                <Button variant="outline" size="sm" icon={<Download className={ICON} aria-hidden />} busy={downloads.pending.has('all')} busyLabel="Downloading…"
                  onClick={() => void download('all', items)}>
                  Download all {total} {unit(total)}
                </Button>
              )}
          </>
        )}
      </div>
      {perProfile && <p className="text-sm text-muted">Applied is recorded automatically by Bid Track.</p>}
      {pickedItems.length > 0 && (
        <BulkBar count={pickedItems.length} onClear={clear} urls={picked.map((id) => urlOf.get(id))}>
          {!live && <Button variant="success" size="sm" busy={busy === 'bulk-unhide'} busyLabel="Unhiding…" disabled={working} onClick={() => void hide(picked, false, 'bulk-unhide')}>Unhide {picked.length}</Button>}
          {live && step === 'ready' && <Button variant="success" size="sm" busy={busy === 'bulk-tailor'} busyLabel="Tailoring…" disabled={working} onClick={() => void tailor(picked, 'bulk-tailor')}>Tailor {picked.length}</Button>}
          {live && step === 'tailored' && <Button variant="success" size="sm" busy={busy === 'bulk-mark'} busyLabel="Marking…" disabled={working} onClick={() => void markReady(picked)}>Mark ready ({picked.length})</Button>}
          {live && step !== 'ready' && (
            <Button variant="outline" size="sm" icon={<Download className={ICON} aria-hidden />} busy={downloads.pending.has('bulk')} busyLabel="Downloading…" onClick={() => void download('bulk', pickedItems)}>
              Download {pickedItems.length}
            </Button>
          )}
          {live && step !== 'ready' && <Button variant="outline" size="sm" onClick={openExport}>Export to sheet</Button>}
          {perProfile && <Button variant="outline" size="sm" busy={busy === 'bulk-unready'} busyLabel="Undoing…" disabled={working} onClick={() => void unready(pickedItems, 'bulk-unready')}>Undo ready ({pickedItems.length})</Button>}
          {live && step === 'ready' && <Button variant="outline" size="sm" busy={busy === 'bulk-move'} busyLabel="Moving…" disabled={working} onClick={() => void moveToReview(picked, 'bulk-move')}>Move to Review</Button>}
          {live && (step === 'ready' || step === 'tailored') && <Button variant="outline" size="sm" busy={busy === 'bulk-hide'} busyLabel="Hiding…" disabled={working} onClick={() => void hide(picked, true, 'bulk-hide')}>Hide for me</Button>}
        </BulkBar>
      )}
      <div className="table-wrap refresh-region" aria-busy={stale || undefined}>
        {!showTable ? (
          error ? (
            <ErrorState compact title="Couldn't load jobs" error={error} onRetry={() => void mutate()} retrying={isValidating} />
          ) : filtered ? (
            <EmptyState compact title="No jobs match these filters" description="Try another profile, or clear the filters."
              action={onClearFilters && <Button variant="outline" size="sm" onClick={onClearFilters}>Clear filters</Button>} />
          ) : (
            <EmptyState compact title={empty.title} description={empty.description} />
          )
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="w-8 py-2.5 pl-4 pr-2">
                  <input type="checkbox" className="h-4 w-4" aria-label="Select all" checked={allOn} disabled={!keys.length}
                    ref={(el) => { if (el) el.indeterminate = someOn; }}
                    onChange={(e) => setSelected(new Set(e.target.checked ? keys : []))} />
                </th>
                <th className="px-2 py-2.5 font-medium">Job</th>
                <th className="w-[70px] px-2 py-2.5 font-medium">Match</th>
                <th className="w-[70px] px-2 py-2.5 font-medium">Posted</th>
                {perProfile
                  ? <><th className="px-2 py-2.5 font-medium">Profile</th><th className="px-2 py-2.5 font-medium">Resume</th></>
                  : <th className="px-2 py-2.5 font-medium">Resume per profile</th>}
                <th colSpan={perProfile ? 4 : 1} className="py-2.5 pl-2 pr-4 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="row-divider">
              {!data && <TableStateRow colSpan={cols} loading skeletonRows={4} />}
              {items.map((r) => {
                const warning = checksWarning(r.checks);
                const p = perProfile ? r.profiles[0] : undefined;
                const score = p ? p.score : r.topScore;
                const k = keyOf(r);
                const openIt = () => openRow({ rowId: r.rowId, runId: r.runId, accountId: p?.accountId });
                const isOpen = r.rowId === openId && (!p || open?.accountId === p.accountId);
                const unreadKey = `unready:${k}`;
                const rowTailor = `tailor:${r.rowId}`;
                const rowMove = `move:${r.rowId}`;
                const cell = 'whitespace-nowrap py-2.5 pl-1 text-right';
                return (
                  <tr key={k} className={`relative align-top hover:bg-zinc-50 dark:hover:bg-zinc-800/40 ${isOpen ? 'bg-sky-50 dark:bg-sky-950/40' : ''}`}>
                    <td className="w-8 py-3 pl-4 pr-2"><input type="checkbox" className="relative z-10 mt-0.5 h-4 w-4" aria-label={`Select ${r.company}${p ? ` for ${p.name}` : ''}`} checked={selected.has(k)} onChange={() => toggle(k)} /></td>
                    <td className="px-2 py-3">
                      <JobTitle url={r.url} label={r.title || '(no title)'} ariaLabel={`${r.title || '(no title)'} at ${r.company}${p ? ` for ${p.name}` : ''}`} />{r.manual && <ManualTag />}
                      {/* The row's one way into the side panel: a real button, stretched over the row by its ::after. */}
                      <button type="button" aria-current={isOpen || undefined} onClick={openIt}
                        className="mt-0.5 block cursor-pointer break-words text-left text-sm text-body outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400">
                        <CompanyLine company={r.company} location={r.location} employerHidden={r.employerHidden} />
                        <span className="sr-only">, show details{p ? ` for ${p.name}` : ''}</span>
                      </button>
                      {r.reviewedBy && <div className="mt-0.5 text-xs text-muted">Reviewed by {r.reviewedBy}{r.checkedBy && ` · checked by ${r.checkedBy}`}</div>}
                      {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{warning}</div>}
                    </td>
                    <td className="px-2 py-3 text-sm">
                      {score != null && score >= minMatch ? (
                        <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400" title={`At or above the minimum match (${minMatch})`}>
                          {score}<Check className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">, meets the minimum match</span>
                        </span>
                      ) : <span className="text-body">{score ?? '—'}</span>}
                    </td>
                    <td className="px-2 py-3 text-sm text-muted">{postedAge(r.postedDate) || '—'}</td>
                    {p ? (
                      <>
                        <td className="px-2 py-3 text-sm text-body">{p.name}</td>
                        <td className="max-w-[200px] truncate px-2 py-3 text-sm text-muted" title={p.file ?? undefined}>{p.file ?? '—'}</td>
                        <td className={cell}>
                          {r.coverLetter
                            ? <Button variant="outline" size="sm" className="relative z-10" busy={copies.pending.has(`${k}:letter`)} busyLabel="Copying…" onClick={() => copy(r, 'letter')}>Copy cover letter</Button>
                            : <span className="px-1 text-sm text-muted">No cover letter yet</span>}
                        </td>
                        <td className={cell}>
                          {r.answers !== 0
                            ? <Button variant="outline" size="sm" className="relative z-10" busy={copies.pending.has(`${k}:answers`)} busyLabel="Copying…" onClick={() => copy(r, 'answers')}>Copy answers</Button>
                            : <span className="px-1 text-sm text-muted">No answers yet</span>}
                        </td>
                        <td className={cell}>
                          <Button variant="outline" size="sm" className="relative z-10" icon={<Download className={ICON} aria-hidden />} aria-label={`Download ${p.name} PDF`}
                            busy={downloads.pending.has(`pdf:${r.rowId}:${p.accountId}`)} busyLabel="Downloading…"
                            onClick={() => void savePlan(`pdf:${r.rowId}:${p.accountId}`, { [r.rowId]: [p.accountId] })}>PDF</Button>
                        </td>
                        <td className={`${cell} pr-4`}>
                          <button type="button" className={`${LINK_BTN} relative z-10 px-1 text-sm`} disabled={working} aria-busy={busy === unreadKey || undefined}
                            onClick={() => void unready([r], unreadKey)}>
                            {busy === unreadKey ? <><Spinner size="xs" />Undoing…</> : 'Undo ready'}
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-3"><ProfileChips profiles={live ? profilesFor(r) : r.profiles} minMatch={minMatch} onPick={(accountId) => openRow({ rowId: r.rowId, runId: r.runId, accountId })} /></td>
                        <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">
                          {live && (
                            <span className="inline-flex gap-1.5">
                              {step === 'tailored' && safeHref(r.url) && (
                                <a className="btn-outline btn-sm relative z-10" href={safeHref(r.url)} target="_blank" rel="noopener noreferrer">
                                  Open posting ↗
                                </a>
                              )}
                              {step === 'ready' && !r.profiles.some((x) => x.tailoredJobId) && (
                                <Button variant="outline" size="sm" className="relative z-10" busy={busy === rowMove} busyLabel="Moving…" disabled={working}
                                  aria-label={`Move ${r.title || r.url} to Review`} onClick={() => void moveToReview([r.rowId], rowMove)}>Move to Review</Button>
                              )}
                              {step === 'ready' ? (
                                <Button variant="success" size="sm" className="relative z-10" busy={busy === rowTailor} busyLabel="Tailoring…" disabled={working || isTailoring(r)}
                                  onClick={() => void tailor([r.rowId], rowTailor)}>{isTailoring(r) ? 'Tailoring…' : 'Tailor'}</Button>
                              ) : (
                                <Button variant="outline" size="sm" className="relative z-10" icon={<Download className={ICON} aria-hidden />}
                                  aria-label={`Download PDFs for ${r.title || '(no title)'} at ${r.company}`}
                                  busy={downloads.pending.has(`job:${r.rowId}`)} busyLabel="Downloading…" onClick={() => void download(`job:${r.rowId}`, [r])}>PDFs</Button>
                              )}
                            </span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {fresh && error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
          Couldn't refresh the list. The rows above may be out of date.
          <button type="button" className={`${LINK_BTN} text-sm`} disabled={isValidating} onClick={() => void mutate()}>Retry</button>
        </p>
      )}
      {confirmDialog}
      {openId && (
        <JobSidePanel rowId={openId} focusAccountId={open?.accountId} step={view} minMatch={minMatch} resumeModel={model?.id} onClose={() => setOpen(null)}
          busy={busy} downloading={downloads.pending}
          onTailor={(rowIds) => void tailor(rowIds, `tailor:${rowIds[0]}`)} onDownload={(rowIds, accountId) => void downloadRows(rowIds, accountId)}
          onHide={(rowIds, h) => void hide(rowIds, h, `${h ? 'hide' : 'unhide'}:${rowIds[0]}`)}
          onMoveToReview={(rowIds) => void moveToReview(rowIds, `move:${rowIds[0]}`)}
          onChanged={() => { void mutate(); onChanged(); }} onDirty={discard?.onDirty} />
      )}
      <ExportSheetDialog open={!!exporting} scope={exporting?.scope} runId={exporting?.runIds ?? []} onClose={() => setExporting(null)} onExported={() => { void mutate(); onChanged(); }} />
    </div>
  );
}
