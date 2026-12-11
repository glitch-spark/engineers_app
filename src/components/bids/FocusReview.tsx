import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import useSWR, { mutate as globalMutate, preload } from 'swr';
import toast from 'react-hot-toast';
import { CheckCircle2 } from 'lucide-react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { useDialog } from '../../lib/useDialog';
import Button from '../Button';
import { ErrorState, LoadingState } from '../states';
import BidEvidence from './BidEvidence';
import FocusToolbar from './FocusToolbar';
import Kbd from './Kbd';
import ReviewActions, { type ReviewAction } from './ReviewActions';
import StepViewer, { defaultStep } from './StepViewer';
import { dayParts } from '../bidders/weekDates';
import { byFirstAt, dialogIsOpen, isTypingTarget, reasonLabel } from './util';
import { safeHref } from '../../lib/safeHref';
import type { ReviewSwitch } from '../../lib/bidsUrl';
import type { ReportClock } from '../../lib/bidderFilters';
import { useReportClock } from '../../lib/useReportClock';

type Bid = api.BidReviewItem;

/** What a decision replaced; Undo puts exactly this back. */
interface UndoEntry {
  bidId: string;
  title: string;
  /** The status this session set; Undo only applies while the bid still has it. */
  status: api.BidStatus;
  prev: { status: api.BidStatus; reason: api.RejectReason | null; note: string | null };
  toastId: string;
}

const UNDO_MAX = 50;
/** A press this soon after a "Changed by" notice appeared doesn't count as having seen it. */
const NOTICE_GRACE_MS = 600;

// Same key and data as the list's screenshot panel, so the two share the cache.
const shotsKey = (id: string) => ['bid-screenshots', id] as const;
const fetchShots = ([, id]: readonly [string, string]) => api.bidScreenshots(id);

const titleOf = (b: Bid) => b.jobTitle || b.jobDomain || 'Untitled job';
const changedText = (b: Bid) => `Changed by ${b.reviewedByName || 'another reviewer'} to ${b.status}`;
const GONE_TEXT = 'No longer in this queue';

/** After a decision in a given list: the next bid in it, else the first one still pending (`from` excluded). */
function nextInList(ids: string[], bids: Bid[], from: Bid): string | null {
  const after = ids[ids.indexOf(from.id) + 1];
  if (after) return after;
  const pending = new Set(bids.filter((b) => b.status === 'pending').map((b) => b.id));
  return ids.find((id) => id !== from.id && pending.has(id)) ?? null;
}

/** The pending bid to show after `from`: the next one in order, else the oldest left (`from` itself excluded). */
function nextPending(bids: Bid[], from: Bid): string | null {
  const left = bids.filter((b) => b.status === 'pending' && b.id !== from.id).sort(byFirstAt);
  return (left.find((b) => byFirstAt(b, from) > 0) ?? left[0])?.id ?? null;
}

interface Notice {
  bidId: string;
  text: string;
  at: number;
  /** 'gone': the bid shown before left the queue on a refresh, and this one replaced it. */
  kind: 'changed' | 'gone';
  /** For 'gone': the title of the bid that left. */
  goneTitle?: string;
}

/** A day's bids (the day panel's walk), or a server queue of pending bids (`/bids/pending`): a day, pay week, range or
 * every pending bid. */
export type FocusScope = { day: string } | { queue: api.PendingQuery };

/** The Review switch in the toolbar; `value` null checks no option (another day or pay week). */
export interface FocusScopeSwitch {
  value: ReviewSwitch | null;
  onChange: (v: ReviewSwitch) => void;
}

/** What the overlay walks, whichever endpoint it came from. `label` and `who` name the scope in the toolbar. */
interface FocusData {
  bids: Bid[];
  label: string;
  who: string | null;
}

/** A dateless day / pay-week queue means "the current one", which the server resolves from now on every request: after a
 * cutoff a refresh would return the next period. The overlay fixes that date once per visit from the server clock. */
const needsClockDate = (scope: FocusScope) =>
  'queue' in scope && (scope.queue.period === 'day' || scope.queue.period === 'week') && !scope.queue.date;
const clockDate = (scope: FocusScope, clock: ReportClock) =>
  'queue' in scope && scope.queue.period === 'day' ? clock.today : clock.payWeekStart;

/** Clock skew slack for `since`: a bid decided just before the overlay opened (by the server's clock) still shows. */
const SINCE_SLACK_MS = 60_000;

async function loadScope(scope: FocusScope, bidderId: string | undefined, visit: number): Promise<FocusData> {
  if ('queue' in scope) {
    // `since` keeps the bids decided while the overlay is open, so the shown one can say "Changed by…" instead of vanishing.
    const data = await api.listPendingBids({ ...scope.queue, since: new Date(visit - SINCE_SLACK_MS).toISOString() });
    return { bids: data.bids, label: data.label, who: data.bidderName ?? 'All bidders' };
  }
  const data = await api.listBids({ day: scope.day, bidderId: bidderId || undefined });
  const p = dayParts(scope.day);
  return { bids: data.bids, label: `${p.weekday} ${p.date}`, who: bidderId ? (data.summary[bidderId]?.name ?? null) : 'All bidders' };
}

/**
 * Full-screen review overlay over the bids of a fixed day (one bidder or all) or a server queue of pending bids, decided
 * from the keyboard. `ids` (e.g. a filtered day table, in its order) is the list to walk, starting at `startAt`; without
 * it `set: 'pending'` walks the pending bids oldest first and `set: 'all'` every bid of the scope. `bidderId` filters a
 * day scope; a queue carries its own filters. `scopeSwitch` adds the Review switch (Today / This pay week / Range / All
 * pending) to the toolbar.
 */
export default function FocusReview({
  scope,
  bidderId,
  startAt,
  ids,
  set,
  onExit,
  scopeSwitch,
}: {
  scope: FocusScope;
  bidderId?: string;
  startAt?: string;
  ids?: string[];
  set: 'pending' | 'all';
  onExit: () => void;
  scopeSwitch?: FocusScopeSwitch;
}) {
  // A key per visit: a cached list from an earlier visit is out of date (bids decided in the list since), and pinning a
  // bid from it would start the viewer on one that is no longer pending.
  const [visit] = useState(() => Date.now());
  // The current day / pay week for a dateless queue, fixed at the first clock read of this visit (see needsClockDate).
  const needsDate = needsClockDate(scope);
  const report = useReportClock();
  const [frozenDate, setFrozenDate] = useState<string | null>(null);
  if (needsDate && frozenDate === null && report.clock) setFrozenDate(clockDate(scope, report.clock));
  const ready = !needsDate || frozenDate !== null;
  const fixedScope: FocusScope =
    needsDate && frozenDate && 'queue' in scope ? { queue: { ...scope.queue, date: frozenDate } } : scope;
  const scopeKey = 'day' in fixedScope ? `day:${fixedScope.day}` : `queue:${JSON.stringify(fixedScope.queue)}`;
  const swr = useSWR(ready ? (['bid-focus', scopeKey, bidderId ?? '', visit] as const) : null, () =>
    loadScope(fixedScope, bidderId, visit),
  );
  const { data, mutate } = swr;
  const error = swr.error ?? (ready ? undefined : report.error);
  const retry = () => (ready ? void mutate() : report.retry());

  const all = useMemo(() => (data?.bids ?? []).toSorted(byFirstAt), [data]);
  const pending = useMemo(() => all.filter((b) => b.status === 'pending'), [all]);
  const approved = all.filter((b) => b.status === 'approved').length;
  const rejected = all.filter((b) => b.status === 'rejected').length;

  // The shown bid is pinned by id, so it stays on screen when it stops being pending (changed by someone else).
  const [currentId, setCurrentId] = useState<string | null>(null);
  // startAt only picks the first bid shown: once the reviewer moves on (or runs out of pending bids), it's spent.
  const seed = useRef(startAt);
  const pinned = currentId ? all.find((b) => b.id === currentId) : undefined;
  const current =
    pinned ??
    (!currentId && seed.current ? all.find((b) => b.id === seed.current) : undefined) ??
    pending[0] ??
    null;
  // ←/→ move through the given list, every bid ('all'), or the pending bids plus the shown one if it no longer is.
  const nav = useMemo(() => {
    if (ids) {
      const byId = new Map(all.map((b) => [b.id, b]));
      return ids.map((id) => byId.get(id)).filter((b): b is Bid => !!b);
    }
    if (set === 'all') return all;
    return current && current.status !== 'pending' ? [...pending, current].sort(byFirstAt) : pending;
  }, [ids, set, all, pending, current]);
  const pos = current ? nav.findIndex((b) => b.id === current.id) : -1;
  const after = (bids: Bid[], from: Bid) => (ids ? nextInList(ids, bids, from) : nextPending(bids, from));
  const nextId = current ? after(all, current) : null;

  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<Notice | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [otherFor, setOtherFor] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [step, setStep] = useState<{ bidId: string; index: number } | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [busy, setBusy] = useState(false);
  // The decision being saved, for its button's spinner (null for Undo, which has its own toolbar button).
  const [running, setRunning] = useState<ReviewAction | null>(null);
  const busyRef = useRef(false);
  const noteRef = useRef<HTMLInputElement>(null);

  const rejectOpen = !!current && rejectFor === current.id;
  const otherChosen = rejectOpen && otherFor === current?.id;
  const shownNotice = current && notice?.bidId === current.id ? notice : null;

  // Pin the first bid shown, so a refresh that brings an older pending bid doesn't swap it underneath the reviewer.
  useEffect(() => {
    if (!currentId && current) setCurrentId(current.id);
  }, [currentId, current]);

  // The status the reviewer has seen for the shown bid; a decision is checked against this, not against whatever a
  // background refresh has put on screen since. Only a "Changed by" notice (or this viewer's own decision) moves it.
  const shownRef = useRef<{ bidId: string; status: api.BidStatus } | null>(null);
  const showChanged = useCallback((b: Bid) => {
    shownRef.current = { bidId: b.id, status: b.status };
    noticeRef.current = { bidId: b.id, text: changedText(b), at: Date.now(), kind: 'changed' };
    setNotice(noticeRef.current);
  }, []);
  const expectStatus = (bidId: string, status: api.BidStatus) => {
    if (shownRef.current?.bidId === bidId) shownRef.current = { bidId, status };
  };
  useEffect(() => {
    if (!current) return;
    const shown = shownRef.current;
    if (!shown || shown.bidId !== current.id) shownRef.current = { bidId: current.id, status: current.status };
    else if (shown.status !== current.status) showChanged(current); // a refresh changed it: say so
  }, [current, showChanged]);

  // The viewer's own root: focus parks here when the shown bid changes (see go).
  const rootRef = useRef<HTMLDivElement>(null);
  const go = useCallback((id: string | null) => {
    // A button clicked with the mouse keeps focus across the move, and Enter/Space would then act on the next bid unseen.
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootRef.current?.contains(active)) rootRef.current.focus({ preventScroll: true });
    seed.current = undefined;
    setCurrentId(id);
    noticeRef.current = null;
    setNotice(null);
    setRejectFor(null);
    setOtherFor(null);
    setNote('');
  }, []);

  // The shown bid left the queue on a refresh (not decided here: decided bids stay listed via `since`): say so, and show
  // the next pending bid. The notice is pinned to that bid, so a press right after the swap doesn't count (NOTICE_GRACE_MS).
  const lastPinned = useRef<Bid | null>(null);
  useEffect(() => {
    if (pinned) lastPinned.current = pinned;
  }, [pinned]);
  const lostId = data && currentId && !pinned ? currentId : null;
  useLayoutEffect(() => {
    if (!lostId) return;
    const gone = lastPinned.current?.id === lostId ? lastPinned.current : null;
    const next = gone ? after(all, gone) : (pending[0]?.id ?? null);
    go(next);
    if (next) {
      noticeRef.current = { bidId: next, text: GONE_TEXT, at: Date.now(), kind: 'gone', goneTitle: gone ? titleOf(gone) : undefined };
      setNotice(noticeRef.current);
    }
    // Runs once per lost bid; `all` and `pending` are read from this render.
  }, [lostId]);

  const shotsSWR = useSWR(current ? shotsKey(current.id) : null, fetchShots, {
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
    refreshInterval: 240_000, // signed links live 5 minutes
  });
  const shots = shotsSWR.data;
  const stepIndex = !shots?.length
    ? 0
    : step && step.bidId === current?.id
      ? Math.min(step.index, shots.length - 1)
      : defaultStep(shots);

  // Prefetch the next bid's screenshots and its first-shown image.
  const prefetched = useRef(new Set<string>());
  useEffect(() => {
    if (!nextId || prefetched.current.has(nextId)) return;
    prefetched.current.add(nextId);
    preload(shotsKey(nextId), fetchShots).then(
      (list) => {
        const url = list[defaultStep(list)]?.url;
        if (url) new Image().src = url;
      },
      () => prefetched.current.delete(nextId),
    );
  }, [nextId]);

  // Awaited before moving on, so the decided bid has already left the pending list when the next one is picked.
  const putBid = useCallback(
    (bid: Bid) =>
      mutate((prev) => prev && { ...prev, bids: prev.bids.map((b) => (b.id === bid.id ? bid : b)) }, { revalidate: false }),
    [mutate],
  );

  const run = async (work: () => Promise<void>, action: ReviewAction | null = null) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRunning(action);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
      setRunning(null);
    }
  };

  // The toast's Undo button outlives this render, so it calls the latest undo through a ref.
  const undoRef = useRef<(entry?: UndoEntry) => void>(() => {});

  const decide = (bid: Bid, next: api.BidStatus, rejection?: { reason: api.RejectReason; note: string | null }) => {
    const pressedAt = Date.now();
    return run(async () => {
      try {
        // Someone else may have decided it since it was shown: show that and wait for the action again.
        const seen = shownRef.current?.bidId === bid.id ? shownRef.current.status : bid.status;
        const fresh = await api.getBid(bid.id);
        const changed = fresh.status !== seen;
        if (changed) showChanged(fresh);
        await putBid(fresh);
        // A notice that appeared just before (or during) this press hasn't been read yet: the press doesn't count.
        const n = noticeRef.current;
        if (changed || (n && n.bidId === bid.id && n.at > pressedAt - NOTICE_GRACE_MS)) return;
        if (fresh.screenshotCount !== bid.screenshotCount) void globalMutate(shotsKey(bid.id));
        const updated = await api.reviewBid(bid.id, {
          status: next,
          note: rejection?.note ?? null,
          ...(rejection ? { reason: rejection.reason } : {}),
        });
        expectStatus(bid.id, updated.status);
        const latest = await putBid(updated);
        const entry: UndoEntry = {
          bidId: bid.id,
          title: titleOf(bid),
          status: next,
          prev: { status: fresh.status, reason: fresh.rejectReason, note: fresh.note },
          toastId: `bid-decision-${bid.id}-${Date.now()}`,
        };
        setUndoStack((s) => [...s.slice(1 - UNDO_MAX), entry]);
        const label = next === 'approved' ? 'Approved' : `Rejected · ${reasonLabel(rejection?.reason ?? null) ?? 'no reason'}`;
        notify.action(
          `${label} · ${entry.title}`,
          'Undo',
          // undo dismisses this toast once it runs (not while another decision is still saving).
          () => undoRef.current(entry),
          { id: entry.toastId, duration: 6000 },
        );
        // From the latest data, so a bid decided elsewhere in the meantime is skipped.
        go(after(latest?.bids ?? [], bid));
      } catch (err) {
        notify.error(err, `Failed to ${next === 'approved' ? 'approve' : 'reject'} bid`);
      }
    }, next === 'approved' ? 'approve' : rejection?.reason ?? null);
  };

  const undo = (entry?: UndoEntry) => {
    const target = entry ?? undoStack[undoStack.length - 1];
    if (!target) return;
    return run(async () => {
      toast.dismiss(target.toastId);
      const drop = () => setUndoStack((s) => s.filter((e) => e !== target));
      try {
        const fresh = await api.getBid(target.bidId);
        await putBid(fresh);
        if (fresh.status !== target.status) {
          drop();
          notify.warn(`Not undone. ${changedText(fresh)}.`);
          return;
        }
        const { prev } = target;
        const restored = await api.reviewBid(target.bidId, {
          status: prev.status,
          note: prev.note,
          ...(prev.status === 'rejected' && prev.reason ? { reason: prev.reason } : {}),
        });
        expectStatus(target.bidId, restored.status);
        await putBid(restored);
        drop();
        go(target.bidId);
        notify.info(`Undone: back to ${prev.status}`);
      } catch (err) {
        notify.error(err, "Couldn't undo");
      }
    });
  };
  undoRef.current = (entry) => void undo(entry);

  const toggleReject = () => {
    if (!current) return;
    setRejectFor(rejectOpen ? null : current.id);
    setOtherFor(null);
    setNote('');
  };

  const chooseReason = (reason: api.RejectReason) => {
    if (!current || busyRef.current) return;
    if (reason === 'other') {
      setOtherFor(current.id);
      noteRef.current?.focus();
      return;
    }
    void decide(current, 'rejected', { reason, note: note.trim() || null });
  };

  const submitOther = (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !otherChosen || !note.trim()) return;
    void decide(current, 'rejected', { reason: 'other', note: note.trim() });
  };

  const move = (delta: 1 | -1) => {
    const target = pos < 0 || busyRef.current ? undefined : nav[pos + delta];
    if (target) go(target.id);
  };

  const showStep = (delta: 1 | -1) => {
    if (!current || !shots?.length) return;
    setStep({ bidId: current.id, index: Math.max(0, Math.min(stepIndex + delta, shots.length - 1)) });
  };

  const openFullSize = () => {
    const shot = shots?.[stepIndex];
    const href = safeHref(shot?.url);
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
    else if (shot) notify.warn("This screenshot didn't upload");
  };

  // The overlay is a modal dialog (useDialog: focus moves in and stays, the page behind is out of reach, focus goes
  // back to whatever opened it). Escape closes an open Reject first, then the overlay.
  const dialogRef = useRef<HTMLDivElement>(null);
  const onEscapeRef = useRef(() => {});
  onEscapeRef.current = () => (rejectOpen ? toggleReject() : onExit());
  useDialog(true, dialogRef, () => onEscapeRef.current());

  // The shortcuts listen on the dialog, so they work only while it has focus (WCAG 2.1.4) and never under another
  // dialog opened over it; a key another control already handled (a radio group's arrows) is left alone.
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || dialogIsOpen(dialogRef.current)) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const stepKey = key === 'ArrowUp' || key === 'ArrowDown';
    if (e.repeat && !stepKey) return;
    const reason = api.REJECT_REASONS.find((r) => r.key === key);
    if (key === 'u') void undo();
    else if (!current) return;
    else if (stepKey) showStep(key === 'ArrowDown' ? 1 : -1);
    else if (key === 'ArrowRight' || key === 'j') move(1);
    else if (key === 'ArrowLeft' || key === 'k') move(-1);
    else if (key === 'f') openFullSize();
    else if (key === 'a') void decide(current, 'approved');
    else if (key === 'r') toggleReject();
    else if (reason && rejectOpen) chooseReason(reason.value);
    else return;
    e.preventDefault();
  };

  // Focus can fall to <body> while the overlay stays open (the focused step view remounts on a step key, Escape leaves
  // the reject note, a toast's Undo is dismissed): keys pressed then still reach the review, since nothing else on the
  // page can take them. A key aimed at any other element is left alone.
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const onDocKey = (e: KeyboardEvent) => {
      if (e.target !== document.body && e.target !== document.documentElement) return;
      onKeyRef.current(e as unknown as ReactKeyboardEvent<HTMLDivElement>);
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, []);

  const overlay = (body: React.ReactNode) => (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Bid review"
      tabIndex={-1}
      onKeyDown={onKey}
      className="fixed inset-0 z-[70] overflow-y-auto overscroll-contain bg-zinc-950/90 p-3 outline-none backdrop-blur-sm sm:p-5"
    >
      <div className="mx-auto max-w-[1600px]">{body}</div>
    </div>
  );

  if (!data) {
    return overlay(error ? (
      <ErrorState
        title="Couldn't load the bids"
        error={error}
        onRetry={retry}
        retrying={swr.isValidating}
        action={<Button variant="outline" size="sm" onClick={onExit}>Back</Button>}
      />
    ) : (
      <LoadingState className="panel" label="Loading bids…" />
    ));
  }

  const pendingPos = current ? pending.findIndex((b) => b.id === current.id) : -1;
  const { label, who } = data;
  const progress =
    (ids || set === 'all') && pos >= 0
      ? `Bid ${pos + 1} of ${nav.length} · ${pending.length} pending`
      : pendingPos >= 0
        ? `Bid ${pendingPos + 1} of ${pending.length} pending`
        : `${pending.length} pending`;
  const toolbar = (
    <FocusToolbar
      progress={progress}
      approved={approved}
      rejected={rejected}
      scope={`${label}${who ? ` · ${who}` : ''}`}
      scopeSwitch={scopeSwitch}
      canPrev={!busy && pos > 0}
      canNext={!busy && pos >= 0 && pos < nav.length - 1}
      canUndo={!busy && undoStack.length > 0}
      onExit={onExit}
      onMove={move}
      onUndo={() => void undo()}
    />
  );

  if (!current) {
    return overlay(
      <div className="space-y-4">
        {toolbar}
        <div className="panel flex flex-col items-center gap-3 px-6 py-12 text-center">
          <CheckCircle2 size={32} aria-hidden className="text-emerald-600 dark:text-emerald-400" />
          <p className="text-lg font-semibold">
            {'queue' in scope ? `No pending bids left · ${label}` : `All bids for ${label} reviewed`}
          </p>
          <p className="text-sm text-muted">{approved} approved · {rejected} rejected</p>
          <Button onClick={onExit}>Back</Button>
        </div>
      </div>,
    );
  }

  return overlay(
    <div ref={rootRef} tabIndex={-1} className="space-y-3 outline-none">
      {toolbar}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(18rem,3fr)]">
        <div className="panel min-w-0 p-3 sm:p-4">
          <StepViewer
            bidId={current.id}
            shots={shots}
            error={shotsSWR.error}
            index={stepIndex}
            onSelect={(index) => setStep({ bidId: current.id, index })}
            onRetry={() => void shotsSWR.mutate()}
          />
        </div>
        <aside aria-label="Bid details" className="panel space-y-4 p-4 lg:sticky lg:top-4">
          {shownNotice && (
            <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {shownNotice.kind === 'gone' ? (
                <>
                  <strong>{shownNotice.text}.</strong> {shownNotice.goneTitle ? `"${shownNotice.goneTitle}" left` : 'The bid shown left'}{' '}
                  this queue on a refresh; this is the next pending bid.
                </>
              ) : (
                <>
                  <strong>{shownNotice.text}.</strong> Press the action again to apply it anyway.
                </>
              )}
            </p>
          )}
          <BidEvidence bid={current} shots={shots} />
          <ReviewActions
            busy={busy}
            running={running}
            rejectOpen={rejectOpen}
            otherChosen={otherChosen}
            note={note}
            noteRef={noteRef}
            onNote={setNote}
            onApprove={() => void decide(current, 'approved')}
            onToggleReject={toggleReject}
            onReason={chooseReason}
            onSubmitOther={submitOther}
          />
        </aside>
      </div>
      <p className="hidden text-xs text-zinc-300 sm:block">
        Keys: <Kbd>A</Kbd> approve · <Kbd>R</Kbd> reject, then <Kbd>1</Kbd>–<Kbd>6</Kbd> reason · <Kbd>←</Kbd>/<Kbd>→</Kbd> previous/next bid ·{' '}
        <Kbd>↑</Kbd>/<Kbd>↓</Kbd> steps · <Kbd>F</Kbd> full size · <Kbd>U</Kbd> undo · <Kbd>Esc</Kbd> close
      </p>
    </div>,
  );
}
