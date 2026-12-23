import { useEffect, useId, useRef, useState } from 'react';
import { useSWRConfig, type Key } from 'swr';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { StandupMark, WeekPlan, WeekStandup as Posted } from '../../api/endpoints';
import { noteLines } from '../../lib/bullets';
import { parseServerTime } from '../../lib/interviewTimezone';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { weekDates } from '../../lib/weekSplit';
import Button from '../Button';
import { useUnsavedGuard } from '../LeaveGuard';
import { InlineError } from '../states';
import Metric from './Metric';

const MARKS: { mark: StandupMark; label: string; on: string }[] = [
  { mark: 'done', label: 'Done', on: 'peer-checked:bg-emerald-600 peer-checked:text-white' },
  { mark: 'partly', label: 'Partly', on: 'peer-checked:bg-sky-600 peer-checked:text-white' },
  { mark: 'not', label: 'Not done', on: 'peer-checked:bg-amber-600 peer-checked:text-white' },
];

/** The mark as a small round icon, the same in the posted view and on Team. Decorative where a radio already says it. */
export function MarkIcon({ mark, decorative = false }: { mark: StandupMark; decorative?: boolean }) {
  const name = { done: 'Done', partly: 'Partly done', not: 'Not done' }[mark];
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name };
  const base = 'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold';
  if (mark === 'done') return <span {...a11y} className={`${base} bg-emerald-600 text-white`}>✓</span>;
  if (mark === 'not') return <span {...a11y} className={`${base} border-2 border-amber-500 text-amber-700 dark:text-amber-400`}>✕</span>;
  return (
    <span {...a11y} className={`${base} border-2 border-sky-600 dark:border-sky-400`}>
      <span aria-hidden className="h-2.5 w-1.5 -translate-x-0.5 rounded-l-full bg-sky-600 dark:bg-sky-400" />
    </span>
  );
}

interface Form { marks: Record<string, StandupMark | undefined>; whys: Record<string, string>; extra: string }

const fromPosted = (s: Posted | null | undefined): Form => ({
  marks: Object.fromEntries((s?.goals ?? []).map((g) => [g.text, g.mark])),
  whys: Object.fromEntries((s?.goals ?? []).map((g) => [g.text, g.why])),
  extra: s?.extra ?? '',
});

/** What the form says about these goals, to tell an edited form from the one it started as. */
const snapshot = (f: Form, goals: string[]) =>
  JSON.stringify([goals.map((g) => [f.marks[g] ?? null, f.marks[g] && f.marks[g] !== 'done' ? f.whys[g] ?? '' : '']), f.extra]);

const postedAt = (iso: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit',
}).format(parseServerTime(iso)).replace(/ /g, ' ');

/** The numbers of the week, in the shared metric look. */
function Scores({ week, done, total }: { week: WeekPlan; done: number; total: number }) {
  const n = week.standupNumbers;
  const card = 'min-w-0 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950/60';
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {n && (
        <>
          <div className={card}>
            <Metric label="Weekday bids" done={n.bids.weekday} target={n.bids.weekdayGoal} closed extra={
              <span className="basis-full truncate text-muted">
                Saturday {n.bids.saturday} / {n.bids.saturdayGoal} · Bidder {n.bids.bidder} / {n.bids.bidderGoal}
              </span>
            } />
          </div>
          <div className={card}>
            <Metric label="Interviews" done={n.interviews.done} target={n.interviews.goal} closed extra={
              <span className="basis-full truncate text-muted">
                {[['passed', n.interviews.passed], ['rejected', n.interviews.rejected], ['waiting', n.interviews.waiting]]
                  .filter(([, c]) => c).map(([l, c]) => `${c} ${l}`).join(' · ')}
              </span>
            } />
          </div>
        </>
      )}
      {total > 0 && (
        <div className={card}>
          <Metric label="My goals" done={done} target={total} status={done >= total ? 'All done ✓' : `${done} of ${total} done`} />
        </div>
      )}
    </div>
  );
}

/**
 * The week's standup in the This week card: the numbers, each goal of "My goals this week" marked Done / Partly / Not
 * done, and a free line. Opens Saturday; after posting it reads as a summary with Edit. `readOnly` shows someone else's.
 * Goals are the note's lines as saved; marks belong to the goal's text.
 */
export default function WeekStandup({ week, weekKey, today, readOnly = false }: {
  week: WeekPlan;
  /** The SWR key of the week's read, updated with the post's answer. */
  weekKey: Key;
  today: string;
  readOnly?: boolean;
}) {
  const { mutate } = useSWRConfig();
  const id = useId();
  const standup = week.standup ?? null;
  const goals = [...new Set(noteLines(week.recapNotes))];
  const saturday = weekDates(week.weekStart)[5];
  const opened = today >= saturday;

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Form>(() => fromPosted(standup));
  const [error, setError] = useState<unknown>(null);
  const formOpen = !readOnly && opened && (!standup || editing);
  const dirty = formOpen && snapshot(form, goals) !== snapshot(fromPosted(standup), goals);
  // `query`: a week or person step only changes the query string, and remounts this form through its key.
  useUnsavedGuard(dirty, { query: true });
  // After a post (or Cancel) the submit button is gone: focus goes to Edit.
  const editRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (refocus.current && editRef.current) { editRef.current.focus(); refocus.current = false; }
  });

  const { run, pending } = useAsyncAction(async () => {
    setError(null);
    return api.putWeekStandup(week.weekStart, {
      goals: goals.map((text) => {
        const mark = form.marks[text]!;
        const why = mark === 'done' ? '' : (form.whys[text] ?? '').trim();
        return why ? { text, mark, why } : { text, mark };
      }),
      extra: form.extra.trim(),
    });
  }, {
    error: false,
    onError: (e) => {
      setError(e);
      if (e instanceof ApiError && e.status === 422) void mutate(weekKey); // the goal lines went stale: reload them
    },
    onSuccess: (plan) => {
      void mutate(weekKey, plan, { revalidate: false });
      void mutate(['team-report', week.weekStart]);
      refocus.current = true;
      setEditing(false);
    },
  });

  if (!opened && (readOnly || !standup)) {
    if (readOnly) return null;
    return (
      <Section badge={<span className="badge-neutral">Opens Saturday</span>}>
        <p className="text-sm text-muted">
          On Saturday you report the week: bids and interviews fill in by themselves, and you mark each of your goals above.
        </p>
      </Section>
    );
  }

  if (!formOpen) {
    if (!standup) {
      return <Section><p className="text-sm text-muted">Not posted yet</p></Section>;
    }
    const done = standup.goals.filter((g) => g.mark === 'done').length;
    return (
      <Section
        badge={<PostedBadges standup={standup} />}
        action={!readOnly && <Button ref={editRef} variant="outline" size="sm" onClick={() => { setForm(fromPosted(standup)); setEditing(true); }}>Edit</Button>}
      >
        <div className="space-y-4">
          <Scores week={week} done={done} total={standup.goals.length} />
          {standup.goals.length > 0 && (
            <ul aria-label="Goals of the week" className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {standup.goals.map((g, i) => (
                <li key={i} className="flex items-start gap-2.5 px-3 py-2.5">
                  <MarkIcon mark={g.mark} />
                  <div className="min-w-0">
                    <div className={`break-words text-sm ${g.mark === 'done' ? 'text-muted line-through' : 'text-strong'}`}>{g.text}</div>
                    {g.why && <div className="mt-0.5 break-words text-xs text-muted">{g.why}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {standup.extra && <p className="whitespace-pre-line break-words text-sm text-strong">{standup.extra}</p>}
          {!readOnly && (goals.length !== standup.goals.length || goals.some((g) => !standup.goals.some((p) => p.text === g))) && (
            <p className="text-xs text-muted">Goals changed since posting. Edit to mark them.</p>
          )}
        </div>
      </Section>
    );
  }

  const unmarked = goals.filter((g) => !form.marks[g]).length;
  const hint = `${id}-hint`;
  const markedDone = goals.filter((g) => form.marks[g] === 'done').length;
  const patch = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
  const badge = standup
    ? <PostedBadges standup={standup} />
    : today > saturday ? <span className="badge-warning">Late</span> : <span className="badge-info">Due Sat 6 PM</span>;

  return (
    <Section badge={badge}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!unmarked) void run(); }}>
        <Scores week={week} done={markedDone} total={goals.length} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-strong">My goals</legend>
          {goals.length === 0 && <p className="text-sm text-muted">You set no personal goals this week.</p>}
          {goals.map((g, i) => {
            const m = form.marks[g];
            return (
              <fieldset key={i} className="rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800">
                <legend className="sr-only">{g}</legend>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span aria-hidden className="flex min-w-0 max-w-full items-start gap-2.5 text-sm text-strong">
                    {m ? <MarkIcon mark={m} decorative /> : <span aria-hidden className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-dashed border-zinc-300 dark:border-zinc-600" />}
                    <span className="break-words">{g}</span>
                  </span>
                  <div className="ml-auto inline-flex rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-zinc-700">
                    {MARKS.map((o) => (
                      <label key={o.mark} className="relative cursor-pointer">
                        <input
                          type="radio" name={`${id}-${i}`} value={o.mark} checked={m === o.mark} className="peer sr-only"
                          onChange={() => patch({ marks: { ...form.marks, [g]: o.mark } })}
                        />
                        <span className={`block rounded-md px-2.5 py-1 text-strong peer-focus-visible:ring-2 peer-focus-visible:ring-sky-600 dark:peer-focus-visible:ring-sky-400 ${o.on}`}>
                          {o.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                {m && m !== 'done' && (
                  <input
                    className="input mt-2 block w-full" maxLength={300} aria-label="What happened? (optional)" placeholder="What happened? (optional)"
                    value={form.whys[g] ?? ''} onChange={(e) => patch({ whys: { ...form.whys, [g]: e.target.value } })}
                  />
                )}
              </fieldset>
            );
          })}
        </fieldset>
        <div>
          <label htmlFor={`${id}-extra`} className="form-label">Anything else about the week? <span className="font-normal text-muted">(optional)</span></label>
          <textarea
            id={`${id}-extra`} rows={2} maxLength={2000} value={form.extra} onChange={(e) => patch({ extra: e.target.value })}
            className="input block w-full resize-none [field-sizing:content] [@supports(not_(field-sizing:content))]:min-h-16"
          />
        </div>
        {error != null && <InlineError title="Couldn't post the week standup" error={error} />}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {unmarked > 0 && <span id={hint} className="text-xs text-muted">Mark {unmarked} more goal{unmarked > 1 ? 's' : ''} to post</span>}
          {standup && <Button variant="outline" disabled={pending} onClick={() => { refocus.current = true; setEditing(false); setError(null); }}>Cancel</Button>}
          <Button type="submit" busy={pending} busyLabel={standup ? 'Saving…' : 'Posting…'} disabled={unmarked > 0} aria-describedby={unmarked > 0 ? hint : undefined}>
            {standup ? 'Save changes' : 'Post week standup'}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PostedBadges({ standup }: { standup: Posted }) {
  return <><span className="badge-success">Posted {postedAt(standup.submittedAt)}</span>{standup.late && <span className="badge-warning">Late</span>}</>;
}

function Section({ badge, action, children }: { badge?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby="week-standup-title">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 id="week-standup-title" className="text-sm font-semibold text-strong">Week standup</h3>
        {badge}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  );
}
