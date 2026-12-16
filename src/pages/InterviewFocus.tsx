import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import useSWR from 'swr';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Minus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import * as api from '../api/endpoints';
import { apiFetch } from '../api/client';
import type { InterviewStageEntry } from '../api/endpoints';
import { useAuth } from '../auth/useAuth';
import { useInterviewTimezone } from '../lib/useInterviewTimezone';
import ZoneSelect from '../components/interview/ZoneSelect';
import InterviewPanel, { type PanelMode } from '../components/interview/InterviewPanel';
import Button from '../components/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { notify } from '../lib/notify';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { formatProfileLabel } from '../lib/countries';
import {
  interviewStatusBadgeClass,
  interviewStatusLabel,
  normalizeInterviewStatus,
  normalizeInterviewStage,
  stageBadgeClass,
  stageLabel,
  statusWhy,
} from '../lib/stageBadge';
import ThemeToggle from '../components/ThemeToggle';
import { formatScheduledDate } from '../components/interview/format';
import type { Interview } from '../components/interview/types';
import { safeHref } from '../lib/safeHref';
import { useBriefDownload } from '../components/interview/useBriefDownload';
import { SummaryOnlyView } from '../components/interview/InterviewSummary';
import RoundEvaluationSection from '../components/interview/RoundEvaluationSection';
import NameWithAvatar from '../components/NameWithAvatar';

type StepTone = 'done' | 'failed' | 'muted' | 'pending';

function stepTone(e: InterviewStageEntry): StepTone {
  const status = normalizeInterviewStatus(e.status);
  if (status === 'rejected') return 'failed';
  if (status === 'passed' || status === 'completed') return 'done';
  if (status === 'canceled') return 'muted';
  return 'pending';
}

const STEP_CIRCLE: Record<StepTone, string> = {
  done: 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:border-emerald-500',
  failed: 'bg-red-500 text-white border-red-500',
  muted: 'bg-zinc-200 text-zinc-500 border-zinc-200 dark:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700',
  pending: 'bg-white text-sky-700 border-sky-500 dark:bg-zinc-950 dark:text-sky-300 dark:border-sky-400',
};

/** Screen-reader text for a step's outcome (the circle shows it by colour + icon). */
function stepStatusText(e: InterviewStageEntry): string {
  return e.status ? interviewStatusLabel(e.status) : 'No status';
}

const STEP_ANIM_MS = 900;

type PanelState = { mode: PanelMode; roundId?: string };

/** Where Back goes: the page this one was opened from (`location.state.from` in the app, `?from=` from a new tab),
 *  when it is a path in this app; else the interview's summary on the Interviews page. */
export function backTarget(stateFrom: unknown, paramFrom: string | null, interviewId: string): string {
  const from = typeof stateFrom === 'string' ? stateFrom : paramFrom;
  // A path in this app only ("//evil.com" is another site).
  if (from && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/interview/')) return from;
  return `/interviews?panel=${interviewId}`;
}

export default function InterviewFocusPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { user } = useAuth();

  const { data, isLoading, isValidating, error, mutate } = useSWR(
    id ? (['interview', id] as const) : null,
    () => api.getInterview(id!),
    { revalidateOnFocus: false },
  );
  const iv = data as unknown as Interview | undefined;
  const history = useMemo(() => iv?.stageHistory ?? [], [iv]);

  const [panel, setPanelState] = useState<PanelState | null>(null);
  // The panel stays mounted after it closes so it can slide out; each opening starts it afresh.
  const [panelKey, setPanelKey] = useState(0);
  const lastPanel = useRef<PanelState | null>(null);
  if (panel) lastPanel.current = panel;
  const openPanel = (next: PanelState) => {
    setPanelState(next);
    setPanelKey((k) => k + 1);
  };
  const [animatingId, setAnimatingId] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();

  const stageParam = searchParams.get('stage');
  const selected = history.find((e) => e.id === stageParam) ?? history[history.length - 1];

  const selectStage = useCallback(
    (stageId: string) => {
      const next = new URLSearchParams(searchParams);
      next.set('stage', stageId);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // `?brief=<roundId>` (the Slack "Download brief" button): run the brief download for that round once, then drop it.
  const { tz } = useInterviewTimezone();
  const { start: startBrief, busy: briefing, dialog: briefDialog } = useBriefDownload(tz);
  const briefParam = searchParams.get('brief');
  const briefRan = useRef('');
  useEffect(() => {
    if (!briefParam || !iv) return;
    const key = `${iv._id}:${briefParam}`;
    if (briefRan.current === key) return;
    briefRan.current = key;
    const next = new URLSearchParams(searchParams);
    next.delete('brief');
    setSearchParams(next, { replace: true });
    if (iv.summaryOnly) {
      // Someone else's interview: no brief, and nothing is requested for it.
      notify.info("The brief is only available to this interview's owner, its caller and the team that runs interviews.");
    } else if (history.some((e) => e.id === briefParam)) {
      void startBrief(iv, briefParam).then((resumeSaved) => {
        if (!resumeSaved) notify.info("If the resume didn't download, allow downloads for this site and click Download brief again.");
      });
    } else notify.error('That round is no longer on this interview.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [briefParam, iv]);

  useDocumentTitle(iv?.companyName ? `${iv.companyName} · Interview` : 'Interview');

  useEffect(() => {
    if (!animatingId) return;
    const t = window.setTimeout(() => setAnimatingId(null), STEP_ANIM_MS);
    return () => window.clearTimeout(t);
  }, [animatingId]);

  if (!id) return <div className="p-6 text-muted">Missing interview id.</div>;
  if (isLoading) {
    return (
      <div className="shell-content flex min-h-dvh items-center justify-center">
        <LoadingState label="Loading interview…" />
      </div>
    );
  }
  if (error || !iv) {
    const status = (error as { status?: number } | undefined)?.status;
    const title =
      status === 403 ? 'You don\'t have access to this interview'
      : status === 404 ? 'This interview no longer exists'
      : 'Couldn\'t load this interview';
    return (
      <div className="shell-content min-h-dvh p-6">
        <ErrorState
          className="mx-auto max-w-xl"
          title={title}
          error={error}
          onRetry={status === 403 || status === 404 ? undefined : () => void mutate()}
          retrying={isValidating}
          action={(
            <Link to="/interviews" className="btn-outline btn-sm">
              <ArrowLeft size={14} aria-hidden /> Back to Interviews
            </Link>
          )}
        />
      </div>
    );
  }

  const account = typeof iv.accountId === 'object' ? iv.accountId : null;
  const createdById = typeof iv.createdBy === 'string' ? iv.createdBy : iv.createdBy?._id;
  const summaryOnly = !!iv.summaryOnly;
  const canEdit = !summaryOnly && (user?.role === 'admin' || createdById === user?.id);
  const ownerName = typeof iv.createdBy === 'object' ? iv.createdBy?.name : iv.ownerName;
  const applyUpdate = (next: Record<string, unknown>) => mutate(next, { revalidate: false });

  const onDelete = async () => {
    const deleted = await confirm({
      title: 'Delete interview?',
      body: `Deletes this interview and its ${history.length} round${history.length === 1 ? '' : 's'}.`,
      confirmLabel: 'Delete interview',
      action: () => api.deleteInterview(iv._id),
    });
    if (!deleted) return;
    notify.success('Interview deleted');
    navigate('/interviews');
  };

  const shownPanel = lastPanel.current;

  return (
    <div className="shell-content min-h-dvh">
      <header className="shell-surface sticky top-0 z-30 border-b">
        {/* The side panel covers this header (it starts at the top of the page); on a phone the controls wrap to a second row. */}
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 sm:px-6">
          <Link
            to={backTarget((location.state as { from?: unknown } | null)?.from, searchParams.get('from'), iv._id)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
          >
            <ArrowLeft size={16} aria-hidden /> Interviews
          </Link>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {canEdit && (
              // The interview's own actions, apart from the page settings. The side panel covers this header while it is open.
              <div className="flex items-center gap-1.5 sm:border-r sm:border-zinc-200 sm:pr-2.5 dark:sm:border-zinc-700">
                <Button variant="outline" size="sm" onClick={() => openPanel({ mode: 'editDetails' })}>
                  Edit details
                </Button>
                <button
                  type="button"
                  onClick={() => void onDelete()}
                  className="btn-icon text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                  title="Delete interview"
                  aria-label="Delete interview"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
            <ZoneSelect />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              {formatProfileLabel(account?.name, account?.country, 'Interview', account?.region)}
            </p>
            <h1 className="page-title mt-1 break-words">{iv.companyName || 'Untitled company'}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-body">
              <span className="break-words font-medium">{iv.appliedPosition || 'Position not set'}</span>
              {safeHref(iv.jobUrl) && (
                <a href={safeHref(iv.jobUrl)} target="_blank" rel="noopener noreferrer" className="link-inline min-h-6 text-sm">
                  Job description <ExternalLink size={13} aria-hidden />
                </a>
              )}
              {iv.interviewerName && <span className="text-muted">with {iv.interviewerName}</span>}
              {summaryOnly && ownerName && (
                <span className="inline-flex items-center gap-1 text-muted">Owner <NameWithAvatar name={ownerName} size="sm" /></span>
              )}
            </div>
          </div>
          {iv.status && (
            <span className={`badge ${interviewStatusBadgeClass(iv.status)}`}>
              {interviewStatusLabel(iv.status)}
            </span>
          )}
        </section>

        {summaryOnly ? (
          <section className="panel-elevated overflow-hidden" aria-label="Read-only summary">
            <SummaryOnlyView className="space-y-5 p-4" iv={iv} tz={tz} onCallerSaved={(saved) => applyUpdate({ ...(saved as unknown as Record<string, unknown>), summaryOnly: true })} />
            <p className="border-t border-zinc-200 px-4 py-2.5 text-xs text-muted dark:border-zinc-800">
              View only{ownerName ? ` · owned by ${ownerName}` : ''}
            </p>
          </section>
        ) : (
        <>
        <StageStepper
          history={history}
          selectedId={selected?.id}
          animatingId={animatingId}
          canAdd={canEdit}
          onSelect={(sid) => selectStage(sid)}
          onAdd={() => openPanel({ mode: 'addRound' })}
        />

        {selected ? (
          <StageWorkspace
            key={`workspace-${selected.id}`}
            interviewId={iv._id}
            entry={selected}
            index={history.findIndex((e) => e.id === selected.id)}
            canEdit={canEdit}
            ownerId={createdById ?? ''}
            briefing={briefing}
            onBrief={() => void startBrief(iv, selected.id)}
            onEditRound={() => openPanel({ mode: 'editRound', roundId: selected.id })}
            onSaved={applyUpdate}
          />
        ) : (
          <EmptyState
            title="No rounds yet"
            description={canEdit ? 'Add the first round with the + button to start keeping scripts and notes.' : 'Nothing has been recorded for this interview.'}
          />
        )}
        </>
        )}
      </main>

      {shownPanel && !summaryOnly && (
        <InterviewPanel
          key={panelKey}
          open={!!panel}
          interview={iv}
          initialMode={shownPanel.mode}
          initialRoundId={shownPanel.roundId}
          flushTop
          onClose={() => setPanelState(null)}
          onChanged={async (saved) => {
            if (!saved) {
              navigate('/interviews');
              return;
            }
            const before = new Set(history.map((e) => e.id));
            await applyUpdate(saved as unknown as Record<string, unknown>);
            const added = (saved.stageHistory ?? []).find((e) => !before.has(e.id));
            if (added) {
              setAnimatingId(added.id);
              selectStage(added.id);
            }
          }}
        />
      )}

      {briefDialog}
      {confirmDialog}
    </div>
  );
}

function StageStepper({
  history,
  selectedId,
  animatingId,
  canAdd,
  onSelect,
  onAdd,
}: {
  history: InterviewStageEntry[];
  selectedId?: string;
  animatingId: string | null;
  canAdd: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  const { tz } = useInterviewTimezone();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const el = selectedId ? tabRefs.current[selectedId] : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let next = -1;
    if (e.key === 'ArrowRight') next = Math.min(idx + 1, history.length - 1);
    else if (e.key === 'ArrowLeft') next = Math.max(idx - 1, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = history.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = history[next];
    onSelect(target.id);
    tabRefs.current[target.id]?.focus();
  };

  // Steps + the trailing "+" share one track so connectors line up.
  const slots = history.length + (canAdd ? 1 : 0);

  return (
    // overscroll-x-contain: swiping past the end of the steps doesn't trigger the browser's Back.
    <nav className="panel-elevated overflow-x-auto overscroll-x-contain px-2 pb-4 pt-2 sm:px-4" aria-label="Interview rounds">
      <ol className="flex min-w-full" role="tablist" aria-orientation="horizontal">
        {history.map((entry, i) => {
          const tone = stepTone(entry);
          const isSelected = entry.id === selectedId;
          const isNew = entry.id === animatingId;
          const nextIsNew = history[i + 1]?.id === animatingId;
          const hasConnector = i < slots - 1;
          const connectorToAdd = i === history.length - 1 && canAdd;
          return (
            <li key={entry.id} role="presentation" className="relative flex min-w-[104px] flex-1 flex-col items-center">
              {hasConnector && (
                <span
                  aria-hidden
                  className={`absolute left-1/2 top-[33px] w-full ${
                    connectorToAdd
                      ? 'border-t-2 border-dashed border-zinc-200 dark:border-zinc-700'
                      : 'h-0.5 bg-zinc-200 dark:bg-zinc-700'
                  }`}
                >
                  {!connectorToAdd && tone === 'done' && (
                    <span className={`absolute inset-0 bg-emerald-500 ${nextIsNew ? 't-step-line-fill' : ''}`} />
                  )}
                  {!connectorToAdd && tone !== 'done' && nextIsNew && (
                    <span className="t-step-line-fill absolute inset-0 bg-zinc-300 dark:bg-zinc-600" />
                  )}
                </span>
              )}
              <span className="flex h-5 items-start" aria-hidden>
                <ChevronDown
                  size={16}
                  className={`text-zinc-500 transition-opacity duration-200 dark:text-zinc-400 ${isSelected ? 'opacity-100' : 'opacity-0'}`}
                />
              </span>
              <button
                ref={(el) => { tabRefs.current[entry.id] = el; }}
                type="button"
                role="tab"
                id={`stage-tab-${entry.id}`}
                aria-selected={isSelected}
                aria-controls="stage-workspace"
                tabIndex={isSelected ? 0 : -1}
                onClick={() => onSelect(entry.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className="group flex flex-col items-center gap-1.5 rounded-lg px-2 focus-visible:outline-none"
              >
                <span
                  className={`relative z-[1] flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold tabular-nums transition-shadow duration-200 ${STEP_CIRCLE[tone]} ${
                    isSelected
                      ? 'ring-4 ring-zinc-900/10 dark:ring-white/15'
                      : 'group-hover:ring-4 group-hover:ring-zinc-900/5 dark:group-hover:ring-white/10'
                  } group-focus-visible:ring-2 group-focus-visible:ring-sky-600 group-focus-visible:ring-offset-2 dark:group-focus-visible:ring-sky-400 dark:group-focus-visible:ring-offset-zinc-950 ${isNew ? 't-step-pop' : ''}`}
                >
                  {tone === 'done' ? <Check size={14} strokeWidth={3} aria-hidden />
                    : tone === 'failed' ? <X size={14} strokeWidth={3} aria-hidden />
                    : tone === 'muted' ? <Minus size={14} strokeWidth={3} aria-hidden />
                    : i + 1}
                </span>
                <span className={`flex flex-col items-center ${isNew ? 't-step-pop' : ''}`}>
                  <span className={`whitespace-nowrap text-xs ${isSelected ? 'font-semibold text-strong' : 'font-medium text-body'}`}>
                    {stageLabel(entry.stage)}
                  </span>
                  <span className="text-micro tabular-nums text-faint">
                    {entry.scheduledAt ? formatScheduledDate(entry.scheduledAt, tz) : '—'}
                  </span>
                  <span className="sr-only">, {stepStatusText(entry)}</span>
                </span>
              </button>
            </li>
          );
        })}
        {canAdd && (
          <li role="presentation" className="relative flex min-w-[104px] flex-1 flex-col items-center">
            <span className="h-5" aria-hidden />
            <button
              type="button"
              onClick={onAdd}
              aria-haspopup="dialog"
              className="group flex flex-col items-center gap-1.5 rounded-lg px-2 focus-visible:outline-none"
            >
              <span
                className="relative z-[1] flex h-7 w-7 items-center justify-center rounded-full border-2 border-dashed border-zinc-300 bg-white text-zinc-500 transition-[border-color,color] duration-150 group-hover:border-zinc-500 group-hover:text-zinc-900 group-focus-visible:ring-2 group-focus-visible:ring-sky-600 group-focus-visible:ring-offset-2 motion-reduce:transition-none dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-400 dark:group-hover:border-zinc-400 dark:group-hover:text-zinc-100 dark:group-focus-visible:ring-sky-400 dark:group-focus-visible:ring-offset-zinc-950"
              >
                <Plus size={14} strokeWidth={2.5} aria-hidden />
              </span>
              <span className="whitespace-nowrap text-xs font-medium text-muted group-hover:text-strong">Add round</span>
            </button>
          </li>
        )}
      </ol>
    </nav>
  );
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const AUTOSAVE_MS = 800;

/** A round's header and its notes, saved as you type: one save at a time (text typed while one runs goes once it is
 *  back, so an older save can never land last), and notes saved from the round form show here unless typing is
 *  pending. */
function StageWorkspace({
  interviewId,
  entry,
  index,
  canEdit,
  ownerId,
  briefing,
  onBrief,
  onEditRound,
  onSaved,
}: {
  interviewId: string;
  entry: InterviewStageEntry;
  index: number;
  canEdit: boolean;
  ownerId: string;
  briefing: boolean;
  onBrief: () => void;
  onEditRound: () => void;
  onSaved: (next: Record<string, unknown>) => unknown;
}) {
  const { tz } = useInterviewTimezone();
  const [note, setNote] = useState(entry.note ?? '');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const why = statusWhy(entry.status, entry.statusReason, entry.statusNote);

  // Text typed and not sent yet (null: nothing pending), and whether a save is on its way.
  const pending = useRef<string | null>(null);
  const saving = useRef(false);
  const timer = useRef<number | null>(null);
  const mounted = useRef(true);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    // A save is on its way: it sends what was typed meanwhile when it is back.
    if (saving.current || pending.current === null) return;
    const text = pending.current;
    pending.current = null;
    saving.current = true;
    if (mounted.current) setSaveState('saving');
    try {
      const res = await api.updateInterviewStage(interviewId, entry.id, { note: text });
      // Only the newest text's answer updates the page: an older one would put older notes back.
      if (pending.current === null) onSavedRef.current(res);
      if (mounted.current) setSaveState(pending.current === null ? 'saved' : 'saving');
    } catch {
      saving.current = false;
      if (!mounted.current) {
        // The last save after leaving this round failed: nothing on screen shows it, so a toast keeps the text to retry.
        retryLater(interviewId, entry.id, pending.current ?? text, (res) => onSavedRef.current(res));
        pending.current = null;
        return;
      }
      // Kept for Retry (unless newer text was typed, which Retry then sends).
      if (pending.current === null) pending.current = text;
      setSaveState('error');
      return;
    }
    saving.current = false;
    if (pending.current !== null) void flush();
  }, [interviewId, entry.id]);

  // Switching rounds unmounts this workspace; don't drop unsaved typing.
  useEffect(() => () => { void flush(); }, [flush]);

  // Closing or reloading the tab: the debounced save would never run, so send what is typed now. `keepalive` lets the
  // request outlive the page; there is no page left to report a failure on.
  useEffect(() => {
    const onHide = () => {
      if (pending.current === null) return;
      apiFetch(`/interviews/${interviewId}/stages/${entry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ note: pending.current }),
        keepalive: true,
      }).catch(() => undefined);
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [interviewId, entry.id]);

  // Notes saved elsewhere (the round form in the side panel): show them, unless typing here is pending or saving.
  useEffect(() => {
    if (pending.current === null && !saving.current) setNote(entry.note ?? '');
  }, [entry.note]);

  const queue = (text: string) => {
    pending.current = text;
    if (!saving.current) setSaveState('idle');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush(); }, AUTOSAVE_MS);
  };

  return (
    <section
      id="stage-workspace"
      role="tabpanel"
      aria-labelledby={`stage-tab-${entry.id}`}
      className="panel-elevated overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
        <h2 className="sr-only">Round {index + 1}: {stageLabel(entry.stage)}</h2>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs font-medium tabular-nums text-faint">Round {index + 1}</span>
          <span className={`badge ${stageBadgeClass(normalizeInterviewStage(entry.stage))}`}>
            {stageLabel(entry.stage)}
          </span>
          <span className="text-sm tabular-nums text-body">
            {entry.scheduledAt ? formatScheduledDate(entry.scheduledAt, tz) : 'No date'}
          </span>
          {entry.status && (
            <span className={`badge ${interviewStatusBadgeClass(entry.status)}`}>
              {interviewStatusLabel(entry.status)}
            </span>
          )}
          {why && (
            <p className="basis-full whitespace-pre-wrap break-words text-sm text-body">
              <span className="font-medium text-strong">{why.label}:</span> {why.text}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" busy={briefing} busyLabel="Preparing…" onClick={onBrief}
            icon={<Download size={13} aria-hidden />}
            title="A PDF of this round, plus the resume, to share with whoever takes the interview">
            Download brief
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" icon={<Pencil size={13} aria-hidden />} onClick={onEditRound}>
              Edit round
            </Button>
          )}
        </div>
      </div>

      <div className="p-5">
        {canEdit ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor="stage-note" className="form-label">Notes for this round</label>
              <span role="status" className={`text-xs ${saveState === 'error' ? 'text-red-700 dark:text-red-400' : 'text-faint'}`}>
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? (
                  <>
                    Couldn&apos;t save —{' '}
                    <button type="button" className="link font-medium" onClick={() => void flush()} aria-label="Retry saving the notes">
                      Retry
                    </button>
                  </>
                ) : ''}
              </span>
            </div>
            <textarea
              id="stage-note"
              className="input min-h-[280px] resize-y leading-relaxed"
              value={note}
              onChange={(e) => { setNote(e.target.value); queue(e.target.value); }}
              onBlur={() => { void flush(); }}
              placeholder="What went well, what to prepare for next time…"
            />
          </>
        ) : (
          // View only: plain text, not a box that looks editable.
          <>
            <h3 className="form-label mb-2">Notes for this round</h3>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-body">{note || 'No notes for this round.'}</p>
            <p className="hint mt-3">View only: the interview&apos;s owner and admins edit the notes.</p>
          </>
        )}
        <RoundEvaluationSection interviewId={interviewId} ownerId={ownerId} round={entry} />
      </div>
    </section>
  );
}

/** A notes save that failed after its round was left: an error toast with Retry, which holds the text until it saves. */
function retryLater(interviewId: string, roundId: string, text: string, onSaved: (res: Record<string, unknown>) => unknown) {
  const toastId = `notes-retry-${roundId}`;
  notify.action("Couldn't save your notes for this round.", 'Retry', () => {
    api.updateInterviewStage(interviewId, roundId, { note: text })
      .then((res) => {
        onSaved(res);
        notify.success('Notes saved');
      })
      .catch(() => retryLater(interviewId, roundId, text, onSaved));
  }, { id: toastId });
}
