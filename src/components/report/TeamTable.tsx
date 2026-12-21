import type { ReactNode, Ref } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { TeamRow } from '../../api/endpoints';
import { inertWhile } from '../../lib/motion';
import { standupClock, standupsDue } from '../../lib/standup';
import { useDataFor } from '../../lib/useDataFor';
import { GOAL_COLS, interviewsOf, weekGoals, type GoalField } from '../../lib/weekSplit';
import { BulletList } from '../BulletField';
import Button from '../Button';
import { SkeletonTable } from '../LoadingSpinner';
import { EmptyState, ErrorState, InlineError } from '../states';

const fmt = (n: number) => n.toLocaleString('en-US');
/** The name column stays in view when the table scrolls sideways on a phone (opaque, over the scrolled cells). */
const PIN = 'sticky left-0 z-10 bg-white dark:bg-zinc-950';
const PIN_HEAD = 'sticky left-0 z-10 bg-zinc-50 dark:bg-zinc-900';
const NUM = 'px-3 py-2 text-right';

const doneOf = (r: TeamRow): Record<GoalField, number> => ({
  weekday: r.bidsWeekday, sat: r.bidsSaturday, bidder: r.done.bidsBidder, interviews: interviewsOf(r.done),
});

/** "595 / 1,000"; just the number done when there is no goal. */
function Progress({ done, goal }: { done: number; goal: number }) {
  return (
    <span className="whitespace-nowrap tabular-nums text-muted">
      <span className="font-medium text-strong">{fmt(done)}</span>{goal > 0 && ` / ${fmt(goal)}`}
    </span>
  );
}

/** Standups posted of those due by now. One posted before 6 PM counts as due, so it never reads "1 of 0". */
function Standups({ posted, due, started }: { posted: number; due: number; started: boolean }) {
  const of = Math.max(posted, due);
  if (of === 0) return <span className="whitespace-nowrap text-muted">{started ? 'None due yet' : 'Not started'}</span>;
  return <span className={`whitespace-nowrap ${posted >= of ? 'badge-success' : 'badge-warning'}`}>{posted} of {of} posted</span>;
}

/** Everyone's week (every signed-in user): goals, standups and notes. A name opens that person's week. A week step keeps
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
    // The week of the rows on screen: `week` may still be loading.
    const clock = standupClock();
    const due = standupsDue(data.weekStart, clock);
    const started = data.weekStart <= clock.today;
    const rows = data.users.map((user) => ({ user, done: doneOf(user), goals: weekGoals(user) }));
    body = (
      <div
        className="table-wrap refresh-region p-0" role="region" aria-label="Team week, scrolls sideways" tabIndex={0}
        aria-busy={stale || undefined} {...inertWhile(stale)}
      >
        <table aria-labelledby="team-week-title" className="w-full min-w-[960px] text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className={`px-4 py-2 font-medium ${PIN_HEAD}`}>Person</th>
              {GOAL_COLS.map((c) => <th key={c.field} scope="col" className={`${NUM} font-medium`}>{c.label}</th>)}
              <th scope="col" className="px-3 py-2 font-medium">Standups</th>
              <th scope="col" className="px-3 py-2 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ user, done, goals }) => (
              <tr key={user.userId} className="table-row">
                {/* A real button opens the person; its ::after covers this pinned (sticky = positioned) cell only, so the row itself is not clickable. */}
                <th scope="row" className={`px-4 py-2 text-left font-medium ${PIN}`}>
                  <button type="button" onClick={() => onOpenUser(user.userId)}
                    className="text-left text-strong underline-offset-2 hover:underline focus-visible:outline-0 after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-sky-600 dark:focus-visible:after:outline-sky-400">
                    {user.name || user.email}
                  </button>
                </th>
                {GOAL_COLS.map(({ field }) => <td key={field} className={NUM}><Progress done={done[field]} goal={goals[field]} /></td>)}
                <td className="px-3 py-2"><Standups posted={user.standupsPosted} due={due} started={started} /></td>
                <td className="w-72 px-3 py-2">{user.recapNotes.trim() ? <BulletList text={user.recapNotes} /> : <span className="text-muted">None</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-200 font-medium dark:border-zinc-800">
              <th scope="row" className={`px-4 py-2 text-left text-strong ${PIN}`}>Team</th>
              {GOAL_COLS.map(({ field }) => (
                <td key={field} className={NUM}>
                  <Progress done={rows.reduce((n, r) => n + r.done[field], 0)} goal={rows.reduce((n, r) => n + r.goals[field], 0)} />
                </td>
              ))}
              <td className="px-3 py-2" />
              <td className="px-3 py-2" />
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  return (
    <section className="space-y-3" aria-labelledby="team-week-title">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 id="team-week-title" className="section-title">Team week</h2>
        {canEdit && <Button ref={editRef} onClick={onEdit}>Set weekly goals</Button>}
      </div>
      {error && data && current && (
        <InlineError title="Couldn't refresh the team" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {body}
    </section>
  );
}
