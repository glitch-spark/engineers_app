import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import type { DayItem } from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { stageLabel } from '../../lib/stageBadge';
import Button from '../Button';
import { ErrorState, InlineError } from '../states';
import { appToday } from '../../lib/timezone';
import { inertWhile } from '../../lib/motion';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { addDays, dayDate, dayLabel, mondayOf, monthDay } from '../../lib/week';
import { daysWithoutResult, needsInputKey, useNeedsInputActions } from '../interview/useNeedsInputActions';
import ItemRow, { kept } from '../report/ItemRow';
import type { RowResult } from '../report/ItemRow';
import { cleanEntries } from '../report/LogEntries';
import HomeNotes from './HomeNotes';
import PendingItems, { usePending } from './PendingItems';
import PipelineTable, { PIPELINE_GROUPS } from './PipelineTable';
import TodayRound, { asNeedsInput, roundKey, roundState, useNow } from './TodayRound';
import WeekTable from './WeekTable';
import { useDataFor } from '../../lib/useDataFor';

type Result = RowResult;
/** A log result goes out with its blank-note rows dropped; text / choice go only when the person changed them (text raw: the server strips it) (a stale choice is a 422). */
const body = (r: Result) => ({
  done: r.done,
  value: r.value,
  ...(r.entries ? { entries: cleanEntries(r.entries) } : {}),
  ...(r.textChanged ? { text: r.text ?? '' } : {}),
  ...(r.choiceChanged ? { choice: r.choice ?? null } : {}),
});
const DEBOUNCE_MS = 800;

const num = (n: number) => n.toLocaleString('en-US');
/** ' (95 approved · 12 pending)' after a bidder count; pending left out at 0; '' with no split or no bids. */
const bidderSplit = (approved: number | undefined, pending: number | undefined, label: 'approved' | '✓') =>
  approved === undefined || pending === undefined || approved + pending === 0 ? ''
    : ` (${num(approved)} ${label}${pending ? ` · ${num(pending)} pending` : ''})`;
const UNDER = 'font-semibold text-amber-700 dark:text-amber-300';
const REACHED = 'font-semibold text-emerald-700 dark:text-emerald-400';
type Autosave = 'saving' | 'saved' | 'failed' | null;
const AUTOSAVE_TEXT: Record<NonNullable<Autosave>, string> = { saving: 'Saving…', saved: 'Saved', failed: "Couldn't save" };

/** Home's first load, shaped like Today (a heading line and the rows), announced once. */
function TodaySkeleton() {
  return (
    <section className="panel space-y-3 p-4" aria-busy="true">
      <span role="status" className="sr-only">Loading today…</span>
      <div aria-hidden="true" className="flex items-center justify-between">
        <div className="skeleton h-5 w-48 animate-pulse" />
        <div className="skeleton h-4 w-24 animate-pulse" />
      </div>
      {Array.from({ length: 5 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-9 w-full animate-pulse" />)}
    </section>
  );
}
const LINE = 'flex flex-wrap items-center gap-2 px-1 py-2 text-sm text-body';
const NAME = 'w-24 shrink-0 font-semibold text-strong';
const AMOUNT = 'min-w-0 flex-1 basis-52 tabular-nums';
const WEEK = 'whitespace-nowrap text-xs text-muted';

/**
 * A person's own Home (user, 2026-11-21): what waits on them, today's to-do list (every row has a box;
 * all ticked = good to go), then the week as a read-only table with the weekly goals under it. Fed by the day read,
 * the week read and the pending read; after any save the page reads them again.
 *
 * With `userId` it is the admin's view of that person: the same page, read for them. Their to-dos, goals and
 * follow-ups are theirs to tick, so those boxes are disabled. `day` (admin only; default today) is the day the first
 * block shows and whose week the table shows: a past day lists what was done, with no follow-ups and no result
 * buttons (those are about now, and stay in Pending items).
 *
 * `readOnly` (a teammate reading someone's Home, user 2026-11-24): the same view with no answer buttons at all,
 * neither on today's rounds nor in Pending items.
 */
export default function MyHome({ userId, day: picked, readOnly = false }: { userId?: string; day?: string; readOnly?: boolean }) {
  const who = userId ? [userId] : []; // own Home keeps its keys, so nothing it shares a cache with changes
  const today = appToday();
  const day = picked ?? today;
  const isToday = day === today;
  const thisWeek = mondayOf(day) === mondayOf(today);
  const mode = userId ? 'admin' : 'owner';
  const now = useNow();
  const { tz } = useInterviewTimezone();
  const { mutate: globalMutate } = useSWRConfig();
  // A day or week step (the admin's view of a person) keeps the shown day and week on screen until the next arrive.
  const { data: plan, error, isLoading, isValidating, mutate } = useSWR(
    ['home-day', day, ...who], () => api.getDayPlan(day, userId), { revalidateOnFocus: false, keepPreviousData: true },
  );
  const week = useSWR(
    ['home-week', today, ...who, ...(thisWeek ? [] : [mondayOf(day)])],
    () => api.getDashboardWeek({ today, ...(userId ? { userId } : {}), ...(thisWeek ? {} : { weekOf: day }) }),
    { keepPreviousData: true },
  );
  const dayStale = isLoading && !!plan;
  const weekStale = week.isLoading && !!week.data;
  const weekCurrent = useDataFor([today, who, thisWeek ? '' : mondayOf(day)], week.data); // false: kept from another week
  const pipeline = useSWR(['person-pipeline', userId ?? ''], () => api.getInterviewPipeline(userId));
  const [pipelineOpen, setPipelineOpen] = useState(false); // reference, not a to-do: one line until opened
  const rounds = plan?.todayInterviews ?? [];
  const nowRounds = isToday ? rounds : []; // what the day block answers for Pending items: only today's
  const { followUps, total: older, loading: pendingLoading } = usePending(mode, userId, nowRounds, isToday);
  // What the page shows besides the day: the week and the pending items (follow-ups included).
  const refreshRest = () => globalMutate((key) => Array.isArray(key) && ['home-week', 'home-pending', 'interviews-needs-input', 'person-pipeline', 'team-today'].includes(key[0]));
  const refresh = () => Promise.all([mutate(), refreshRest()]);
  const { dialog, outcomeButtons, followUp, isSaving } = useNeedsInputActions(refresh);
  const [local, setLocal] = useState<Record<string, Result>>({}); // optimistic, until saved
  const [unticking, setUnticking] = useState<Record<string, true>>({}); // goal ids being un-ticked on an earlier day
  const [failedUntick, setFailedUntick] = useState<Record<string, string>>({}); // goal id -> day it was done on
  const [failed, setFailed] = useState<Record<string, Result>>({}); // last attempt per failed item, for Retry
  const timers = useRef<Record<string, { t: ReturnType<typeof setTimeout>; r: Result }>>({});
  // The autosave status line (Saving… / Saved / Couldn't save): what is waiting or in flight, and what failed.
  const [autosave, setAutosave] = useState<Autosave>(null);
  const inFlight = useRef(0);
  const failing = useRef(new Set<string>());
  // Saves run one after another: each answer is the whole day, so the last answer always holds every earlier tick (an
  // older answer arriving after a newer one could otherwise put back a box that was just ticked).
  const chain = useRef<Promise<void>>(Promise.resolve());
  // Leaving the page (e.g. to the Daily plan) must not lose a pending edit: send it now,
  // then refresh the Daily plan's cache so it never opens (and re-posts) stale data. A failure says so (a toast:
  // the page is gone), so the edit is never lost without notice.
  useEffect(() => () => {
    for (const [id, { t, r }] of Object.entries(timers.current)) {
      clearTimeout(t);
      api.putDayProgress(today, { results: { [id]: body(r) } })
        .then((next) => globalMutate(['day-plan', today, 'me'], next, false))
        .catch((e) => notify.error(e, "Couldn't save your last change on Home"));
    }
    timers.current = {};
  }, [today, globalMutate]);

  // A failed read, also of another day while the last one is still on screen (its date isn't the asked day).
  if (error && (!plan || plan.date !== day)) {
    return <ErrorState title="Couldn't load today" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  }
  // Today waits for the pending read too: Pending items sits above it, so arriving later it would push the to-dos
  // down under the pointer.
  if (!plan || pendingLoading) return <TodaySkeleton />;

  const settleAutosave = () => {
    if (inFlight.current > 0 || Object.keys(timers.current).length > 0) return;
    setAutosave(failing.current.size ? 'failed' : 'saved');
  };
  const save = (id: string, r: Result) => {
    delete timers.current[id];
    inFlight.current += 1;
    setAutosave('saving');
    const attempt = async () => {
      try {
        const next = await api.putDayProgress(today, { results: { [id]: body(r) } });
        await mutate(next, false);
        refreshRest();
        failing.current.delete(id);
        setFailed(({ [id]: _, ...rest }) => rest);
        // keep newer typing, and a log row still being typed (a blank row isn't saved),
        // and a text with edge whitespace (the server stores it stripped, which would eat the space between words)
        if (!timers.current[id] && !r.entries?.some((e) => !e.note.trim()) && (r.text ?? '') === (r.text ?? '').trim()) setLocal(({ [id]: _, ...rest }) => rest);
      } catch {
        failing.current.add(id);
        setFailed((f) => ({ ...f, [id]: r }));
        if (!timers.current[id]) setLocal(({ [id]: _, ...rest }) => rest); // back to the last saved result
      } finally {
        inFlight.current -= 1;
        settleAutosave();
      }
    };
    // Nothing else in flight: start now; else after the save before it.
    chain.current = inFlight.current === 1 ? attempt() : chain.current.then(attempt);
    return chain.current;
  };
  const change = (id: string, r: Result) => {
    setLocal((l) => ({ ...l, [id]: r }));
    setAutosave('saving');
    clearTimeout(timers.current[id]?.t);
    timers.current[id] = { t: setTimeout(() => void save(id, r), DEBOUNCE_MS), r };
  };
  const untick = async (id: string, doneOn: string) => {
    setUnticking((u) => ({ ...u, [id]: true }));
    try {
      await api.putDayProgress(doneOn, { results: { [id]: { done: false } } });
      setFailedUntick(({ [id]: _, ...rest }) => rest);
      await refresh();
    } catch {
      setFailedUntick((f) => ({ ...f, [id]: doneOn }));
    } finally {
      setUnticking(({ [id]: _, ...rest }) => rest);
    }
  };
  const retry = (id: string) => {
    if (failedUntick[id]) return untick(id, failedUntick[id]);
    const r = failed[id];
    setLocal((l) => ({ ...l, [id]: r }));
    save(id, r);
  };

  const dow = thisWeek ? dayDate(today).getDay() : 0; // 1 = Mon .. 6 = Sat; a past week has no days left
  const t = plan.targets;
  const bids = plan.bidsTotals ?? { // an older server: the same numbers from the day's own fields
    self: plan.done.bidsSelf, selfTarget: t.bidsSelf || null, bidder: plan.bidsBidderAuto, bidderTarget: t.bidsBidder || null,
    total: plan.done.bidsSelf + plan.bidsBidderAuto, target: t.bidsSelf + t.bidsBidder || null,
  };
  const bidsOk = !bids.target || bids.total >= bids.target;
  const intTarget = t.interviewsSelf + t.interviewsCaller;
  const marked = plan.interviewsMarked; // missing from an older server: the row then shows the plain count, with no box
  const toCome = rounds.some((r) => ['upcoming', 'now'].includes(roundState(r, now)));
  const interviewsOk = !!marked && marked.marked >= marked.total && !toCome;
  const hasRounds = !!marked && (marked.total > 0 || rounds.length > 0);
  const w = week.data;
  const weekBids = w && (w.bids.week ?? w.bids);
  const monday = w?.week.start.slice(0, 10) ?? mondayOf(today);
  const daysLeft = dow >= 1 && dow <= 5 ? `${7 - dow} days left` : dow === 6 ? 'last day' : '';
  const daily = plan.items.filter((i) => kept(i) && i.scope === 'routine');
  const weekly = plan.items.filter((i) => kept(i) && i.scope === 'goal');
  const disabled = !plan.weekSaved || !!userId;
  // A goal done only by its week total has no done day: it can't be un-ticked from Home.
  const weekMet = (i: DayItem) => i.scope === 'goal' && !!plan.progress[i.id]?.done && !plan.progress[i.id]?.doneOn;
  const doneEarlier = (i: DayItem) => {
    const on = plan.progress[i.id]?.doneOn;
    return i.scope === 'goal' && on && on !== day ? on : null;
  };
  const resultOf = (i: DayItem) => {
    const saved: Result = { done: i.result?.done ?? false, value: i.result?.value ?? null, ...(i.kind === 'log' ? { entries: i.result?.entries ?? [] } : {}), ...(i.kind === 'text' || i.kind === 'choice' ? { text: i.result?.text ?? '', choice: i.result?.choice ?? null } : {}) };
    const r = local[i.id] ?? (i.scope === 'goal' ? { ...saved, done: plan.progress[i.id]?.done ?? saved.done } : saved);
    return weekMet(i) ? { ...r, done: true } : r;
  };
  const isDone = (i: DayItem) => (unticking[i.id] ? false : resultOf(i).done);
  const count = (list: DayItem[]) => `${list.filter(isDone).length} of ${list.length} done`;
  // Every row of Today with a box, and whether it is ticked (a follow-up leaves the list once it is done). Bids with
  // no target and a day with no round have nothing to reach: no box, so an empty day never reads as "all done".
  const boxes = [...(bids.target ? [bidsOk] : []), ...(hasRounds ? [interviewsOk] : []), ...followUps.map(() => false), ...daily.map(isDone)];
  const toGo = boxes.filter((b) => !b).length;
  const open = pipeline.data?.items ?? [];
  const pipelineLine = PIPELINE_GROUPS.map(([key, , short]) => [open.filter((p) => p.status === key).length, short] as const)
    .filter(([n]) => n > 0).map(([n, short]) => `${n} ${short}`).join(' · ');

  const row = (item: DayItem) => {
    const doneOn = doneEarlier(item);
    // A log, text or choice goal is edited today whatever day it was first done: an edit must never un-tick that day.
    const earlier = ['log', 'text', 'choice'].includes(item.kind) ? null : doneOn;
    const met = weekMet(item);
    const busy = !!unticking[item.id];
    return (
      <Fragment key={item.id}>
        <ItemRow
          item={item}
          result={busy ? { done: false, value: item.result?.value ?? null } : earlier ? { done: true, value: item.result?.value ?? null } : resultOf(item)}
          profiles={plan.profiles}
          week={item.scope === 'goal' ? plan.progress[item.id] : undefined}
          disabled={disabled || item.archived || busy}
          compact
          valueLocked={!!earlier}
          doneLocked={met}
          note={busy ? undefined : doneOn ? `done ${dayDate(doneOn).toLocaleDateString('en-US', { weekday: 'short' })}` : met ? 'week target met' : undefined}
          onChange={(r) => (earlier ? untick(item.id, earlier) : change(item.id, met ? { ...r, done: item.result?.done ?? false } : r))}
        />
        {(failedUntick[item.id] || (failed[item.id] && !local[item.id])) && (
          <li role="alert" className="flex flex-wrap items-center gap-2 px-1 py-1 text-xs text-red-700 dark:text-red-400">
            <span className="min-w-0 break-words">Couldn&rsquo;t save {item.text}.</span>
            <Button variant="outline" size="sm" onClick={() => void retry(item.id)}>Retry</Button>
          </li>
        )}
      </Fragment>
    );
  };
  // A self-ticking box: the real (disabled) checkbox is kept for screen readers, the drawn one shows green once
  // ticked and dashed until then, as in the prototype (a disabled native box is always grey).
  const autoBox = (name: string, checked: boolean) => (
    <span className="relative inline-flex h-4 w-4 shrink-0" title="Ticks itself">
      <input type="checkbox" disabled checked={checked} readOnly aria-label={`${name} — ticks itself`} className="sr-only" />
      <span
        aria-hidden
        className={`flex h-4 w-4 items-center justify-center rounded text-micro font-bold leading-none text-white ${checked ? 'bg-emerald-600' : 'border border-dashed border-zinc-400 dark:border-zinc-500'}`}
      >
        {checked && '✓'}
      </span>
    </span>
  );

  return (
    <>
      {dialog}
      <PendingItems mode={mode} userId={userId} today={nowRounds} apart={isToday} onSaved={refresh} readOnly={readOnly} />
      {/* A day step keeps this day on screen, dimmed and out of reach, until the next one is in. */}
      <section className="panel refresh-region p-4" aria-busy={dayStale || undefined} {...inertWhile(dayStale)}>
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-heading">{isToday ? `Today · ${dayLabel(day)}` : dayLabel(day)}</h2>
          {plan.weekSaved && boxes.length > 0 && (
            <span className="text-xs text-muted">
              <b className="font-semibold text-body">{boxes.length - toGo} of {boxes.length} done</b>{toGo > 0 && ` · ${toGo} to go`}
            </span>
          )}
        </header>
        {/* The autosave line: always on the page (empty at first), so each change of its text is announced. */}
        <p role="status" className={`min-h-[1rem] text-right text-xs ${autosave === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-muted'}`}>
          {autosave ? AUTOSAVE_TEXT[autosave] : ''}
        </p>
        {!plan.weekSaved ? (
          <p className="mt-2 text-sm text-muted">
            {!thisWeek ? 'No goal was set for this week.' : !userId ? 'No goal for this week yet. Your admin sets it.' : 'No goal for this week yet.'}
            {thisWeek && userId && !readOnly && <>{' '}<Link to="/plans?view=setup" className="link underline">Set weekly goals</Link></>}
          </p>
        ) : !boxes.length && <p className="mt-2 text-sm text-muted">No bid target or interviews for this day.</p>}
        <ul aria-label="Daily" className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
          <li className={LINE}>
            {bids.target ? autoBox('Bids target reached', bidsOk) : <span className="w-4 shrink-0" />}
            <span className={NAME}>Bids</span>
            <div className={AMOUNT}>
              <b className={bids.target ? (bidsOk ? REACHED : UNDER) : 'font-semibold text-strong'}>{num(bids.total)}</b>
              {bids.target ? ` of ${num(bids.target)}` : ''}
              <span className="text-xs text-muted">
                {' · '}self <b className="text-body">{num(bids.self)}</b>{bids.selfTarget ? ` / ${num(bids.selfTarget)}` : ''}
                {' · '}bidder <b className="text-body">{num(bids.bidder)}</b>{bids.bidderTarget ? ` / ${num(bids.bidderTarget)}` : ''}
                {bidderSplit(plan.bidsTotals?.bidderApproved, plan.bidsTotals?.bidderPending, 'approved')}
              </span>
              {!!bids.target && (
                <div
                  role="progressbar"
                  aria-label="Bids today"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, Math.round((bids.total / bids.target) * 100))}
                  className="mt-1 h-1.5 max-w-xs overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800"
                >
                  <div className={`h-full ${bidsOk ? 'bg-emerald-600' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, (bids.total / bids.target) * 100)}%` }} />
                </div>
              )}
            </div>
            {weekBids && <span className={WEEK}>{thisWeek ? 'this week' : 'that week'} {num(weekBids.total)}{weekBids.target ? ` of ${num(weekBids.target)}` : ''}</span>}
          </li>
          {!!plan.bidsByRegion?.length && (
            <li className="border-t-0 pb-2 pl-7"><div className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
              {/* Scrolls sideways on a phone instead of widening the page (as WeekTable); keyboard users can scroll it. */}
              <div className="overflow-x-auto" role="region" aria-label="Bids by location, scrolls sideways" tabIndex={0}>
              <table aria-label="Bids by location" className="w-full max-w-md whitespace-nowrap text-xs tabular-nums text-body">
                <thead>
                  <tr>
                    {['Location', 'Self', 'Bidder', 'Total'].map((h) => (
                      <th key={h} scope="col" className="px-2 py-0.5 text-right font-medium text-muted first:pl-0 first:text-left">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.bidsByRegion.map((r) => (
                    <tr key={r.region}>
                      <th scope="row" className="py-0.5 text-left font-normal">{r.region}</th>
                      <td className={`px-2 text-right ${r.selfTarget && r.self < r.selfTarget ? UNDER : ''}`}>
                        {num(r.self)}{r.selfTarget ? ` / ${num(r.selfTarget)}` : ''}
                      </td>
                      <td className="px-2 text-right">{num(r.bidder)}{bidderSplit(r.bidderApproved, r.bidderPending, '✓')}</td>
                      <td className="px-2 text-right">{num(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div></li>
          )}
          <li className={LINE}>
            {hasRounds ? autoBox("Today's interviews all marked", interviewsOk) : <span className="w-4 shrink-0" />}
            <span className={NAME}>Interviews</span>
            <div className={AMOUNT}>
              {!marked ? `${plan.interviews.self + plan.interviews.caller}${intTarget > 0 ? ` of ${intTarget}` : ''}` : (
                <>
                  {!marked.total ? <span className="text-muted">none today</span>
                    : <><b className={interviewsOk ? REACHED : UNDER}>{marked.marked} of {marked.total}</b> marked</>}
                  <span className="text-xs text-muted">
                    {' · '}self <b className="text-body">{rounds.filter((r) => r.who.kind === 'self').length}</b>
                    {' · '}caller <b className="text-body">{rounds.filter((r) => r.who.kind !== 'self').length}</b>
                  </span>
                </>
              )}
            </div>
            {w && <span className={WEEK}>{thisWeek ? 'this week' : 'that week'} {w.interviews.done}{w.interviews.target ? ` of ${w.interviews.target} planned` : ''}</span>}
          </li>
          {rounds.length > 0 && (
            <li className="border-t-0 pb-2">
              <ul aria-label="Today's interviews" className="ml-7 divide-y divide-zinc-100 border-l-2 dark:divide-zinc-800 border-zinc-200 dark:border-zinc-700">
                {rounds.map((iv) => (
                  <TodayRound key={roundKey(iv)} iv={iv} now={now} tz={tz}>
                    {/* an old round with no id of its own can't be answered from here: the Interviews page handles it */}
                    {!readOnly && isToday && roundState(iv, now) === 'unmarked' && !!iv.roundId && (
                      <div className="mt-1.5 flex flex-wrap gap-2">{outcomeButtons(asNeedsInput(iv))}</div>
                    )}
                  </TodayRound>
                ))}
              </ul>
            </li>
          )}
          {followUps.map((row, i) => {
            const days = daysWithoutResult(row);
            return (
              <li key={needsInputKey(row)} className={LINE}>
                {/* the box and its "Follow up" name tick together */}
                <label className={`flex shrink-0 items-center gap-2 ${isSaving(row) || userId ? '' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0"
                    aria-label={`I followed up with ${row.companyName || 'the company'}`}
                    // Stays ticked while it saves; a saved row leaves the list, a failed one comes back unticked.
                    checked={isSaving(row)}
                    disabled={isSaving(row) || !!userId}
                    onChange={() => followUp(row)}
                  />
                  <span className={NAME}>Follow up</span>
                </label>
                <span className="min-w-0 flex-1 basis-52">
                  <Link to={`/interviews?panel=${row.interviewId}`} className="font-medium text-strong hover:underline">{row.companyName || 'Untitled company'}</Link> · {stageLabel(row.stage)}
                  <span className="text-muted"> · {days === null ? 'no result yet' : `no result for ${days} days`}</span>
                </span>
                {i === 0 && <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-micro text-muted dark:border-zinc-700">{userId ? 'theirs to tick' : 'tick when you have followed up'}</span>}
              </li>
            );
          })}
          {daily.map(row)}
          <HomeNotes userId={userId} day={day} today={today} />
        </ul>
        {plan.weekSaved && boxes.length > 0 && toGo === 0 && (
          <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
            <span aria-hidden>✓ </span>{userId ? 'All done for the day.'
              : older > 0 ? `All done for today. ${older} older item${older === 1 ? '' : 's'} still waiting.`
                : "All done for today. You're good to go."}
          </p>
        )}
      </section>
      <section className="panel refresh-region p-4" aria-busy={weekStale || undefined}>
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-heading">{thisWeek ? 'This week' : 'Week'} · {monthDay(monday)} – {monthDay(addDays(monday, 5))}</h2>
          <span className="text-xs text-muted">
            {weekly.length > 0 && <b className="font-semibold text-body">{count(weekly)}</b>}{weekly.length > 0 && daysLeft && ' · '}{daysLeft}
          </span>
        </header>
        {week.error && (!w || !weekCurrent) ? (
          <InlineError className="mt-2" title="Couldn't load this week" error={week.error} onRetry={() => void week.mutate()} retrying={week.isValidating} />
        ) : w ? <WeekTable week={w} today={today} /> : (
          // Sized like the table (a header, three bid rows, Interviews, the legend), so the to-dos below don't jump.
          <div className="mt-3 space-y-2" aria-busy="true">
            <span role="status" className="sr-only">Loading the week…</span>
            {Array.from({ length: 6 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-7 w-full animate-pulse" />)}
          </div>
        )}
        {weekly.length > 0 && (
          <>
            <div className="mt-4 text-micro font-medium uppercase tracking-wider text-muted">
              <span>Weekly to-dos</span><span className="normal-case tracking-normal"> · {count(weekly)}</span>
            </div>
            <ul aria-label="Weekly to-dos" className="space-y-0.5">{weekly.map(row)}</ul>
          </>
        )}
      </section>
      {/* every open interview as it stands now, last on the page and folded (user, 2026-11-21); a failed read says so */}
      {pipeline.error && !pipeline.data && (
        <section aria-label="Interview pipeline" className="panel p-4">
          <InlineError title="Couldn't load the interview pipeline" error={pipeline.error} onRetry={() => void pipeline.mutate()} retrying={pipeline.isValidating} />
        </section>
      )}
      {open.length > 0 && (
        <section aria-label="Interview pipeline" className="panel p-4">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="card-title">
              <button type="button" aria-expanded={pipelineOpen} onClick={() => setPipelineOpen(!pipelineOpen)}>
                <span aria-hidden>{pipelineOpen ? '▾ ' : '▸ '}</span>Interview pipeline <span className="text-xs font-normal text-muted">· {open.length} open</span>
              </button>
            </h2>
            <span className="text-xs text-muted">{pipelineLine}</span>
          </header>
          {pipelineOpen && <div className="mt-2"><PipelineTable items={open} /></div>}
        </section>
      )}
    </>
  );
}
