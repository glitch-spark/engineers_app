import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import useSWR, { useSWRConfig } from 'swr';
import { ApiError } from '../../api/client';
import * as api from '../../api/endpoints';
import type { DayPlan, StandupInput } from '../../api/endpoints';
import { cleanNote, noteLength } from '../../lib/bullets';
import { notify } from '../../lib/notify';
import { PLAN_KEYS } from '../../lib/planView';
import { dayStatus, STATUS_LABEL, useStandupClock, type StandupStatus } from '../../lib/standup';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { dayLabel } from '../../lib/week';
import { interviewsOf } from '../../lib/weekSplit';
import BulletField, { BulletList } from '../BulletField';
import Button from '../Button';
import { useUnsavedGuard } from '../LeaveGuard';
import { SkeletonText } from '../LoadingSpinner';
import { ErrorState, InlineError } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';

const MAX_ANSWER = 2000;
const QUESTIONS = [
  { field: 'notes', label: 'What did you do today?' },
  { field: 'blockers', label: 'Any blockers? (optional)' },
  { field: 'next', label: 'What is next? (optional)' },
] as const;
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
export function StandupAnswers({ notes, blockers, next }: StandupInput) {
  const answers = [['What I did', notes], ['Blockers', blockers], ['Next working day', next]]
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

function Facts({ day, own }: { day: DayPlan; own: boolean }) {
  const planned = day.targets.bidsSelf;
  const facts = [
    { label: own ? 'My bids' : 'Bids', n: day.done.bidsSelf, of: planned > 0 ? ` of ${fmt(planned)} planned` : '' },
    { label: 'Bidder bids', n: day.bidsTotals?.bidder ?? day.done.bidsBidder }, // the totals hold the live count
    { label: 'Interviews', n: interviewsOf(day.done) },
  ];
  return (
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
  );
}

/** What stands in for the answers when nothing is posted and there is no form. */
function emptyText(status: StandupStatus | null, planned: number, readOnly: boolean): string {
  switch (status) {
    case null: return 'No standup is needed on a Sunday.';
    case 'upcoming': return `${planned > 0 ? `${fmt(planned)} bids planned.` : 'No bids planned yet.'} ${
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
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  const stored: StandupInput = { notes: day?.notes ?? '', blockers: day?.blockers ?? '', next: day?.next ?? '' };
  const answers: StandupInput = { ...stored, ...edits };
  const dirty = !readOnly && Object.keys(unsaved(edits, stored)).length > 0;
  const submitted = !!day?.submitted;
  const status = day ? dayStatus({ date, submitted, late: day.late }, clock) : null;
  const canPost = status === 'due' || status === 'missed';
  // Typed text keeps its form, also when the standup is posted or deleted elsewhere (Slack) meanwhile. An edit form with
  // nothing typed goes with its standup: it must not stay open to post before 6 PM.
  const showForm = !readOnly && ((editing && submitted) || dirty || canPost);

  useUnsavedGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  // Every other view of the standup; this day's own is updated in place.
  const refreshOthers = () => {
    void mutateAll((key) => Array.isArray(key) && key[0] !== 'day-plan' && PLAN_KEYS.includes(key[0]));
    onSaved?.();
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
    });
    (editRef.current ?? headingRef.current)?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setChecked(true);
    const body: StandupInput = { notes: cleanNote(answers.notes), blockers: cleanNote(answers.blockers), next: cleanNote(answers.next) };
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
        {status !== 'upcoming' && <Facts day={day} own={!readOnly} />}
        {showForm ? (
          <form ref={formRef} className="space-y-4" aria-label="Standup" noValidate onSubmit={submit}>
            <p className="hint">Bids and interviews are counted for you from Bid Track and Interviews.</p>
            {QUESTIONS.map(({ field, label }) => (
              <BulletField
                key={field} id={boxId(field)} label={label} maxLength={MAX_ANSWER} required={field === 'notes'}
                value={answers[field]} onChange={(text) => edit(field, text)}
                error={checked && field === 'notes' && !cleanNote(answers.notes) ? 'Write what you did today.' : undefined}
              />
            ))}
            <div className="flex flex-wrap justify-end gap-2">
              {(submitted || !canPost) && <Button variant="outline" disabled={pending} onClick={close}>Cancel</Button>}
              <Button type="submit" busy={pending} busyLabel={submitted ? 'Saving…' : 'Posting…'}>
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
        ) : <p className="text-sm text-muted">{emptyText(status, day.targets.bidsSelf, readOnly)}</p>}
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
