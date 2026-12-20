import { useId, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { friendlyMessage, notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { InlineError, LoadingState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';

const n = (x: number) => x.toLocaleString('en-US');
const s = (x: number) => (x === 1 ? '' : 's');
/** A typed number: digits only, empty = 0 (the field accepts anything while typing; it's read on Start). */
const count = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : 0);

/**
 * Review leads hand out the day's To review links: a number per reviewer (their total for the day, links they already
 * reviewed included), then Start. Start again re-splits only the links nobody has reviewed yet.
 */
export default function ReviewersPanel({ day, open, info, filters, onClose, onStarted }: {
  day: string;
  open: boolean;
  /** The day's hand-out and how many links are still to review under the team's filters. */
  info: api.ReviewPlanInfo | undefined;
  /** The team's list params, sent with Start (the server hands out the links matching them). */
  filters: Record<string, string>;
  onClose: () => void;
  onStarted: () => void;
}) {
  const formId = useId();
  const { data, error, isValidating, mutate } = useSWR(open ? 'job-scraper-reviewers' : null, api.listReviewers);
  const plan = info?.plan ?? null;
  const prefill = () => Object.fromEntries((plan?.people ?? []).map((p) => [p.id, String(p.number)]));
  const [typed, setTyped] = useState<Record<string, string>>(prefill);
  const [failure, setFailure] = useState<string | null>(null);
  const [ask, askDialog] = useConfirmDialog();
  const reviewers = data?.reviewers ?? [];

  const counts = Object.fromEntries(reviewers.flatMap((r) => (count(typed[r.id]) > 0 ? [[r.id, count(typed[r.id])]] : [])));
  const done = Object.fromEntries((plan?.people ?? []).map((p) => [p.id, p.done]));
  // each number is the person's day total: what they already reviewed counts toward it
  const toHandOut = Object.entries(counts).reduce((sum, [id, k]) => sum + Math.max(0, k - (done[id] ?? 0)), 0);
  const available = info?.available ?? null;
  const people = Object.keys(counts).length;
  const dirty = JSON.stringify(Object.fromEntries(Object.entries(typed).filter(([, v]) => count(v) > 0)))
    !== JSON.stringify(Object.fromEntries(Object.entries(prefill()).filter(([, v]) => count(v) > 0)));

  const started = (r: { assigned: Record<string, number> }) => {
    const handed = Object.values(r.assigned).reduce((a, b) => a + b, 0);
    const to = Object.values(r.assigned).filter((k) => k > 0).length;
    notify.success(`Handed out ${n(handed)} link${s(handed)} to ${n(to)} ${to === 1 ? 'person' : 'people'}`);
    onStarted();
    onClose();
  };
  const start = useAsyncAction(() => api.startReviewPlan(day, counts, filters), {
    error: false, onSuccess: started, onError: (e) => setFailure(friendlyMessage(e, "Couldn't hand out the links. Try again.")),
  });
  const go = () => {
    setFailure(null);
    if (!plan) return void start.run();
    // the dialog keeps its busy button until the hand-out finishes, and shows a failure itself
    void ask({
      title: 'Re-split the links nobody has reviewed yet?',
      body: <p>Links already reviewed stay with whoever reviewed them. Everything still to review is handed out again by these numbers.</p>,
      confirmLabel: 'Re-split', busyLabel: 'Handing out…', tone: 'default',
      action: async () => started(await api.startReviewPlan(day, counts, filters)),
    });
  };

  return (
    <SidePanel open={open} title="Reviewers" onClose={onClose} dirty={dirty} busy={start.pending}
      subtitle={plan ? `Handed out by ${plan.startedBy}` : 'Hand out the day’s links to review'}
      footer={(cancel) => (
        <>
          {cancel}
          <Button type="submit" form={formId} busy={start.pending} busyLabel="Handing out…" disabled={!people || start.pending}>Start</Button>
        </>
      )}>
      {!data ? (
        error
          ? <InlineError title="Couldn't load the reviewers" error={error} onRetry={() => void mutate()} retrying={isValidating} />
          : <LoadingState size="sm" label="Loading the reviewers…" />
      ) : (
        <form id={formId} className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (people && !start.pending) go(); }}>
          <p className="text-sm text-body" role="status">
            {available === null ? '…' : n(available)} to review under these filters · {n(toHandOut)} to hand out ·{' '}
            {available === null ? '…' : toHandOut > available ? `${n(toHandOut - available)} more than there are` : `${n(available - toHandOut)} left over`}
          </p>
          <p className="hint">Each number is the person&apos;s total for the day: links they already reviewed count toward it. A company&apos;s links stay with one person where the numbers allow.</p>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {reviewers.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <label htmlFor={`${formId}-${r.id}`} className="min-w-0 truncate text-sm text-strong" title={r.name}>{r.name}</label>
                <span className="flex items-center gap-2">
                  {done[r.id] ? <span className="text-xs text-muted">{n(done[r.id])} reviewed</span> : null}
                  <input id={`${formId}-${r.id}`} className="input w-20 text-right tabular-nums" type="text" inputMode="numeric" pattern="[0-9]*"
                    enterKeyHint="done" autoComplete="off" placeholder="0" value={typed[r.id] ?? ''} disabled={start.pending}
                    onChange={(e) => setTyped((t) => ({ ...t, [r.id]: e.target.value }))} />
                </span>
              </li>
            ))}
          </ul>
          {failure && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{failure}</p>}
        </form>
      )}
      {askDialog}
    </SidePanel>
  );
}
