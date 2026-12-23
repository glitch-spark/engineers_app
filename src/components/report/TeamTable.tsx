import { Fragment, useState, type ReactNode, type Ref } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { inertWhile } from '../../lib/motion';
import { useDataFor } from '../../lib/useDataFor';
import { interviewsOf, weekGoals } from '../../lib/weekSplit';
import { noteLines } from '../../lib/bullets';
import { BulletList } from '../BulletField';
import Button from '../Button';
import { SkeletonTable } from '../LoadingSpinner';
import { EmptyState, ErrorState, InlineError } from '../states';
import { MarkIcon } from './WeekStandup';

const fmt = (n: number) => n.toLocaleString('en-US');
/** The name column stays in view when the table scrolls sideways (sm and wider; on a phone it would take most of the screen) (opaque, over the scrolled cells). */
const PIN = 'relative sm:sticky sm:left-0 sm:z-10 bg-white dark:bg-zinc-950';
const PIN_HEAD = 'relative sm:sticky sm:left-0 sm:z-10 bg-zinc-50 dark:bg-zinc-900';
const NUM = 'px-3 py-2 text-right';

const TH = 'px-3 py-2 font-medium';
const HEAD_CELLS = ['Weekday bids', 'vs plan', 'Today', 'Bidder bids', 'Interviews'];
const COLS = HEAD_CELLS.length + 1;

/** Weekday bids against the daily targets so far: ahead / on plan / behind by more than 5% of the plan so far. */
export function vsPlan(done: number, plan: number, goal: number): { text: string; badge: string; diff: number } {
  const diff = done - plan;
  if (!goal) return { text: 'No goal set', badge: 'badge-neutral', diff };
  if (diff > 0 && diff > 0.05 * plan) return { text: `${fmt(diff)} ahead`, badge: 'badge-success', diff };
  if (diff < -0.05 * plan) return { text: `${fmt(-diff)} behind`, badge: 'badge-warning', diff };
  return { text: 'On plan', badge: 'badge-info', diff };
}

/** "595 / 1,000"; just the number done when there is no goal. */
function Progress({ done, goal }: { done: number; goal: number }) {
  return (
    <span className="whitespace-nowrap tabular-nums text-muted">
      <span className="font-medium text-strong">{fmt(done)}</span>{goal > 0 && ` / ${fmt(goal)}`}
    </span>
  );
}

/** Everyone's week (every signed-in user): goals, pace and notes. A name opens that person's week. A week step keeps
 *  the shown week on screen (dimmed) until the next one is in. */
export default function TeamTable({ week, onOpenUser, canEdit, onEdit, editRef }: {
  week: string;
  onOpenUser: (userId: string) => void;
  /** Shows "Set weekly goals", which calls `onEdit`. */
  canEdit: boolean;
  onEdit: () => void;
  /** The "Set weekly goals" button, for giving focus back to it. */
  editRef?: Ref<HTMLButtonElement>;
}) {
  const { data, error, mutate, isLoading, isValidating } = useSWR(['team-report', week], () => api.getTeamReport(week), {
    keepPreviousData: true,
  });
  const stale = isLoading && !!data;
  // After a failed week step SWR still holds the previous week: that is not this week's answer.
  const current = useDataFor(week, data);

  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpenIds((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  let allNotes = false;
  let noteIds: string[] = [];
  let body: ReactNode;
  if (error && (!data || !current)) {
    body = <ErrorState title="Couldn't load the team" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  } else if (!data) {
    body = (
      <div className="table-wrap p-4" aria-busy="true">
        <span role="status" className="sr-only">Loading the team…</span>
        <SkeletonTable rows={5} />
      </div>
    );
  } else if (!data.users.length) {
    body = <EmptyState title="No teammates yet" description="People show up here once an admin approves their account." />;
  } else {
    const rows = data.users
      .map((user) => {
        const goal = weekGoals(user);
        return { user, goal, plan: vsPlan(user.bidsWeekday, user.planSoFar, goal.weekday), notes: [...new Set(noteLines(user.recapNotes))] };
      })
      .toSorted((a, b) => Number(!a.goal.weekday) - Number(!b.goal.weekday) || a.plan.diff - b.plan.diff
        || (a.user.name || a.user.email || '').localeCompare(b.user.name || b.user.email || ''));
    const withNotes = rows.filter((r) => r.notes.length);
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
    const todays = rows.flatMap((r) => (r.user.today ? [r.user.today] : []));
    body = (
      <div
        className="table-wrap refresh-region p-0" role="region" aria-label="Team week, scrolls sideways" tabIndex={0}
        aria-busy={stale || undefined} {...inertWhile(stale)}
      >
        <table aria-labelledby="team-week-title" className="w-full min-w-[640px] text-sm tabular-nums">
          <thead className="table-head">
            <tr>
              <th scope="col" className={`px-4 py-2 font-medium ${PIN_HEAD}`}>Person</th>
              {HEAD_CELLS.map((h, i) => <th key={h} scope="col" className={`${TH} ${i === 1 ? '' : 'text-right'}`}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ user, goal, plan, notes }) => {
              const open = openIds.has(user.userId) && notes.length > 0;
              return (
                <Fragment key={user.userId}>
                  <tr className={`table-row ${open ? 'border-b-0' : ''}`}>
                    {/* A real button opens the person; its ::after covers this pinned (sticky = positioned) cell only, so the row itself is not clickable. */}
                    <th scope="row" className={`px-4 py-2 text-left font-medium ${PIN}`}>
                      <button type="button" onClick={() => onOpenUser(user.userId)}
                        className="text-left text-strong underline-offset-2 hover:underline focus-visible:outline-0 after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-sky-600 dark:focus-visible:after:outline-sky-400">
                        {user.name || user.email}
                      </button>
                      {notes.length > 0 && (
                        <button type="button" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} goals of ${user.name || user.email}`} onClick={() => toggle(user.userId)}
                          className="relative mt-0.5 flex max-w-[11rem] items-center gap-1 text-left text-xs font-normal text-muted hover:text-strong">
                          <span aria-hidden="true" className={`inline-block shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}>›</span>
                          {open ? 'Hide goals' : (
                            <>
                              <span className="truncate">{notes[0]}</span>
                              {notes.length > 1 && <span className="shrink-0 text-zinc-400 dark:text-zinc-500">+{notes.length - 1}</span>}
                            </>
                          )}
                        </button>
                      )}
                    </th>
                    <td className={NUM}><Progress done={user.bidsWeekday} goal={goal.weekday} /></td>
                    <td className="px-3 py-2"><span className={`${plan.badge} whitespace-nowrap`}>{plan.text}</span></td>
                    <td className={NUM}>
                      {user.today ? <Progress done={user.today.done} goal={user.today.target} /> : <span className="text-muted">—</span>}
                    </td>
                    <td className={NUM}><Progress done={user.done.bidsBidder} goal={goal.bidder} /></td>
                    <td className={NUM}><Progress done={interviewsOf(user.done)} goal={goal.interviews} /></td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={COLS} className="bg-zinc-50/70 px-4 pb-3 pt-2.5 dark:bg-zinc-950/40">
                        {user.standupGoals ? (
                          <ul aria-label={`Goals this week of ${user.name || user.email}`} className="space-y-1.5 text-sm text-strong">
                            {notes.map((text, i) => {
                              const mark = user.standupGoals?.find((g) => g.text === text)?.mark;
                              return (
                                <li key={i} className="flex items-start gap-2.5">
                                  {mark ? <MarkIcon mark={mark} /> : <span aria-hidden className="h-5 w-5 shrink-0" />}
                                  <span className="min-w-0 break-words">{text}</span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <BulletList text={notes.join('\n')} label={`Goals this week of ${user.name || user.email}`} />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-200 font-medium dark:border-zinc-800">
              <th scope="row" className={`px-4 py-2 text-left text-strong ${PIN}`}>Team</th>
              <td className={NUM}><Progress done={sum((r) => r.user.bidsWeekday)} goal={sum((r) => r.goal.weekday)} /></td>
              <td className="px-3 py-2" />
              <td className={NUM}>
                {todays.length
                  ? <Progress done={todays.reduce((n, t) => n + t.done, 0)} goal={todays.reduce((n, t) => n + t.target, 0)} />
                  : <span className="text-muted">—</span>}
              </td>
              <td className={NUM}><Progress done={sum((r) => r.user.done.bidsBidder)} goal={sum((r) => r.goal.bidder)} /></td>
              <td className={NUM}><Progress done={sum((r) => interviewsOf(r.user.done))} goal={sum((r) => r.goal.interviews)} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
    allNotes = withNotes.length > 0 && withNotes.every((r) => openIds.has(r.user.userId));
    noteIds = withNotes.map((r) => r.user.userId);
  }

  return (
    <section className="space-y-3" aria-labelledby="team-week-title">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 id="team-week-title" className="section-title">Team week</h2>
        <div className="flex items-center gap-2">
          {noteIds.length > 0 && (
            <Button variant="outline" onClick={() => setOpenIds(allNotes ? new Set() : new Set(noteIds))}>
              {allNotes ? 'Hide goals' : 'Show all goals'}
            </Button>
          )}
          {canEdit && <Button ref={editRef} onClick={onEdit}>Set weekly goals</Button>}
        </div>
      </div>
      {error && data && current && (
        <InlineError title="Couldn't refresh the team" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {body}
    </section>
  );
}
