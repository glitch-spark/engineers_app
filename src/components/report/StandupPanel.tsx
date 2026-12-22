import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import useSWR, { useSWRConfig } from 'swr';
import { ApiError } from '../../api/client';
import * as api from '../../api/endpoints';
import type { DayPlan, StandupInput } from '../../api/endpoints';
import { cleanNote, noteLength } from '../../lib/bullets';
import { prefersReducedMotion } from '../../lib/motion';
import { notify } from '../../lib/notify';
import { PLAN_KEYS } from '../../lib/planView';
import { dayStatus, STATUS_LABEL, useStandupClock, type StandupStatus } from '../../lib/standup';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { dayLabel } from '../../lib/week';
import { interviewsOf } from '../../lib/weekSplit';
import BulletField, { BulletList } from '../BulletField';
import Button from '../Button';
import { useNow } from '../home/TodayRound';
import { useUnsavedGuard } from '../LeaveGuard';
import { SkeletonText } from '../LoadingSpinner';
import { ErrorState, InlineError } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import DayInterviews, { roundGroupId, unanswered } from './DayInterviews';

const MAX_ANSWER = 2000;
const QUESTIONS = [
  { field: 'notes', label: 'What did you do today?' },
  { field: 'blockers', label: 'Any blockers? (optional)' },
] as const;
const BLOCK_ID = 'standup-block';
const boxId = (field: keyof StandupInput) => `standup-${field}`;

const fmt = (n: number) => n.toLocaleString('en-US');

/** The answers the person changed, still different from what is stored. */
const unsaved = (edits: Partial<StandupInput>, stored: StandupInput): Partial<StandupInput> =>
  Object.fromEntries(QUESTIONS.flatMap(({ field }) => {
    const text = edits[field];
    return text === undefined || cleanNote(text) === cleanNote(stored[field]) ? [] : [[field, text]];
  }));

const BADGE: Record<StandupStatus, string> = {
  posted: 'badge-success', late: 'badge-success', due: 'badge-info', later: 'badge-neutral', missed: 'badge-warning', upcoming: 'badge-neutral',
};
/** Nothing for a day without a status (an unposted Sunday). */
export const StandupBadge = ({ status }: { status: StandupStatus | null }) =>
  status && <span className={BADGE[status]}>{STATUS_LABEL[status]}</span>;

/** A posted standup's answers; an optional one left empty is not shown. */
export function StandupAnswers({ notes, blockers }: StandupInput) {
  const answers = [['What I did', notes], ['Blockers', blockers]]
    .filter(([label, text]) => label === 'What I did' || cleanNote(text));
  return (
    <dl className="space-y-3">
      {answers.map(([label, text]) => (
        <div key={label} className="space-y-1">
          <dt className="text-xs font-semibold text-muted">{label}</dt>
          <dd>{cleanNote(text) ? <BulletList text={text} /> : <span className="text-sm text-muted">Nothing written</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The day's counted numbers, and how the self bids stand against the day's pace. */
function Facts({ day, own, today, past }: { day: DayPlan; own: boolean; today: boolean; past: boolean }) {
  const pace = day.pace ?? 0; // 0: no goal
  const left = pace - day.done.bidsSelf;
  const facts = [
    { label: own ? 'My bids' : 'Bids', n: day.done.bidsSelf, of: pace > 0 ? ` of ${fmt(pace)} target` : '' },
    { label: 'Bidder bids', n: day.bidsTotals?.bidder ?? day.done.bidsBidder }, // the totals hold the live count
    { label: 'Interviews', n: interviewsOf(day.done) },
  ];
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-3 divide-x divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {facts.map(({ label, n, of }) => (
          <div key={label} className="min-w-0 px-3 py-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-strong">
              {fmt(n)}{of && <span className="text-xs font-normal text-muted">{of}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {pace > 0 && (
        <p className="text-sm">
          {left > 0
            ? <span className="text-amber-700 dark:text-amber-400">{fmt(left)} {past ? 'short' : `to go${today ? ' today' : ''}`}</span>
            : <span className="text-emerald-700 dark:text-emerald-400">Target met</span>}
        </p>
      )}
    </div>
  );
}

/** What stands in for the answers when nothing is posted and there is no form. */
function emptyText(status: StandupStatus | null, pace: number, readOnly: boolean): string {
  switch (status) {
    case null: return 'No standup is needed on a Sunday.';
    case 'upcoming': return `${pace > 0 ? `Target ${fmt(pace)} bids. ` : ''}${
      readOnly ? 'The standup comes in' : 'You write this standup'} at the end of the day.`;
    case 'later': return 'The standup opens at 6 PM Chicago time.';
    case 'due': return 'No standup posted yet.';
    default: return 'No standup was posted.';
  }
}

interface Props {
  /** `YYYY-MM-DD` */
  date: string;
  /** Whose standup; the signed-in person's when left out. */
  userId?: string;
  readOnly: boolean;
  /** After a post, an edit or a delete, also one that ends once the panel is gone. Cached views are already refreshed. */
  onSaved?: () => void;
  /** Must be stable (a state setter): a new function on each render reports again each time, and can loop. */
  onDirtyChange?: (dirty: boolean) => void;
}

/** One person's standup for a day: its counted numbers, and the answers to read or write. */
export default function StandupPanel(props: Props) {
  // Typed text and an open form belong to one person's one day.
  return <Standup key={`${props.userId ?? 'me'} ${props.date}`} {...props} />;
}

function Standup({ date, userId, readOnly, onSaved, onDirtyChange }: Props) {
  const clock = useStandupClock();
  const { mutate: mutateAll } = useSWRConfig();
  const { data: day, error, isValidating, mutate } = useSWR(['day-plan', date, userId ?? 'me'], () => api.getDayPlan(date, userId));
  const [confirm, confirmDialog] = useConfirmDialog();
  // Only the answers the person touched, so new data still fills in the others.
  const [edits, setEdits] = useState<Partial<StandupInput>>({});
  const [editing, setEditing] = useState(false);
  const [checked, setChecked] = useState(false); // a post was tried: a missing answer says so
  const [blockerOpen, setBlockerOpen] = useState(false); // "+ Add a blocker" was clicked
  const [blocked, setBlocked] = useState(false); // a post was held back for an unanswered round
  const now = useNow();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  const stored: StandupInput = { notes: day?.notes ?? '', blockers: day?.blockers ?? '' };
  const answers: StandupInput = { ...stored, ...edits };
  const dirty = !readOnly && Object.keys(unsaved(edits, stored)).length > 0;
  const submitted = !!day?.submitted;
  const status = day ? dayStatus({ date, submitted, late: day.late }, clock) : null;
  const canPost = status === 'due' || status === 'missed';
  // Typed text keeps its form, also when the standup is posted or deleted elsewhere (Slack) meanwhile. An edit form with
  // nothing typed goes with its standup: it must not stay open to post before 6 PM.
  const showForm = !readOnly && ((editing && submitted) || dirty || canPost);
  const showBlocker = blockerOpen || !!stored.blockers || edits.blockers !== undefined;
  const rounds = day?.todayInterviews ?? [];
  const waiting = unanswered(rounds, now).length; // the server refuses the standup until these are answered

  useUnsavedGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  // Every other view of the standup; this day's own is updated in place.
  const refreshPlans = () => void mutateAll((key) => Array.isArray(key) && key[0] !== 'day-plan' && PLAN_KEYS.includes(key[0]));
  const refreshOthers = () => {
    refreshPlans();
    onSaved?.();
  };
  // An answered round: the day's own counts and badge, and the other views of the plan (not `onSaved`: nothing was posted).
  const roundSaved = () => {
    refreshPlans();
    return mutate();
  };

  const { run, pending } = useAsyncAction(async (body: StandupInput) => {
    const saved = await api.putDayPlan(date, body);
    await mutate(saved, { revalidate: false });
    refreshOthers();
    // Focus was in the form, or lost with its disabled button: it goes on to Edit. Anywhere else it stays.
    const active = document.activeElement;
    const follow = !active || active === document.body || !!formRef.current?.contains(active);
    flushSync(() => {
      setEdits((e) => unsaved(e, body)); // what was typed during the post stays
      setEditing(false);
      setChecked(false);
      setBlockerOpen(false);
      setBlocked(false);
    });
    if (follow) editRef.current?.focus();
    return submitted ? 'Standup updated' : 'Standup posted';
  }, { success: (text) => text, error: "Couldn't post your standup. Try again." });

  const edit = (field: keyof StandupInput, text: string) => {
    setEditing(true); // typing the stored answer back must not close the form
    // During a post every edit is kept: typing the old answer back must undo what is being posted.
    setEdits((e) => (pending ? { ...e, [field]: text } : unsaved({ ...e, [field]: text }, stored)));
  };
  const open = () => {
    flushSync(() => setEditing(true));
    document.getElementById(boxId('notes'))?.focus();
  };
  const close = () => {
    flushSync(() => {
      setEdits({});
      setEditing(false);
      setChecked(false);
      setBlockerOpen(false);
      setBlocked(false);
    });
    (editRef.current ?? headingRef.current)?.focus();
  };

  const addBlocker = () => {
    flushSync(() => setBlockerOpen(true));
    document.getElementById(boxId('blockers'))?.focus();
  };
  /** Brings a round waiting on an answer into view, then puts focus on its first answer. */
  const toRound = async (group: HTMLElement | null) => {
    if (!group) return;
    await group.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    group.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const first = unanswered(rounds, now)[0];
    if (first) {
      setBlocked(true);
      void toRound(document.getElementById(roundGroupId(first)));
      return;
    }
    setChecked(true);
    const body: StandupInput = { notes: cleanNote(answers.notes), blockers: cleanNote(answers.blockers) };
    const bad = QUESTIONS.find(({ field }) => noteLength(body[field]) > MAX_ANSWER || (field === 'notes' && !body.notes));
    if (bad) document.getElementById(boxId(bad.field))?.focus();
    else if (submitted && !dirty) close();
    else void run(body);
  };

  const remove = async () => {
    const deleted = await confirm({
      title: 'Delete this standup?',
      body: `The answers for ${dayLabel(date)} are deleted here and in Slack. The bid counts stay.`,
      confirmLabel: 'Delete standup',
      fallbackFocus: headingRef,
      action: async () => {
        try {
          await api.deleteDayPlan(date);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err; // 404: already gone
        }
        void mutate((d) => d && { ...d, notes: '', blockers: '', next: '', submitted: false, submittedAt: null, late: false });
        refreshOthers();
      },
    });
    if (deleted) notify.success('Standup deleted');
  };

  let body;
  if (!day) {
    body = error ? (
      <ErrorState compact title="Couldn't load this standup" error={error} onRetry={() => void mutate()} retrying={isValidating} />
    ) : (
      <div aria-busy="true">
        <span role="status" className="sr-only">Loading the standup…</span>
        <SkeletonText lines={5} />
      </div>
    );
  } else {
    body = (
      <>
        {error && (
          <InlineError title="Couldn't refresh this standup" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        )}
        {status !== 'upcoming' && <Facts day={day} own={!readOnly} today={date === clock.today} past={date < clock.today} />}
        <DayInterviews
          rounds={rounds} readOnly={readOnly} onSaved={roundSaved} now={now}
          describedBy={showForm && blocked && waiting > 0 ? BLOCK_ID : undefined}
        />
        {showForm ? (
          <form ref={formRef} className="space-y-4" aria-label="Standup" noValidate onSubmit={submit}>
            <p className="hint">Bids and interviews are counted for you from Bid Track and Interviews.</p>
            {QUESTIONS.map(({ field, label }) => field === 'blockers' && !showBlocker ? (
              <button key={field} type="button" className="link text-sm" onClick={addBlocker}>+ Add a blocker</button>
            ) : (
              <BulletField
                key={field} id={boxId(field)} label={label} maxLength={MAX_ANSWER} required={field === 'notes'}
                value={answers[field]} onChange={(text) => edit(field, text)}
                error={checked && field === 'notes' && !cleanNote(answers.notes) ? 'Write what you did today.' : undefined}
              />
            ))}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {waiting > 0 && (
                <p id={BLOCK_ID} className={`text-xs ${blocked ? 'font-medium text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  Answer {waiting} interview{waiting === 1 ? '' : 's'} on the Plans page before posting your standup.
                </p>
              )}
              {(submitted || !canPost) && <Button variant="outline" disabled={pending} onClick={close}>Cancel</Button>}
              <Button type="submit" busy={pending} busyLabel={submitted ? 'Saving…' : 'Posting…'} aria-describedby={waiting > 0 ? BLOCK_ID : undefined}>
                {submitted ? 'Save changes' : 'Post standup'}
              </Button>
            </div>
          </form>
        ) : submitted ? (
          <>
            <StandupAnswers {...stored} />
            {!readOnly && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => void remove()}>Delete standup</Button>
                <Button ref={editRef} variant="outline" onClick={open}>Edit standup</Button>
              </div>
            )}
          </>
        ) : <p className="text-sm text-muted">{emptyText(status, day.pace ?? 0, readOnly)}</p>}
      </>
    );
  }

  return (
    <section className="panel space-y-4 p-4" aria-labelledby="standup-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="standup-title" ref={headingRef} tabIndex={-1} className="section-title">{dayLabel(date)} standup</h2>
        <StandupBadge status={status} />
      </div>
      {body}
      {confirmDialog}
    </section>
  );
}
