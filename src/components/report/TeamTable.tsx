import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { TeamRow } from '../../api/endpoints';
import { inertWhile } from '../../lib/motion';
import { useDataFor } from '../../lib/useDataFor';
import { dateParam, isLogStale, mondayOf, parseDateParam } from '../../lib/reportWeek';
import { SkeletonTable } from '../LoadingSpinner';
import { EmptyState, ErrorState } from '../states';
import GoalDone from './GoalDone';

/** The name column stays in view when the table scrolls sideways on a phone (opaque, over the scrolled cells). */
const PIN = 'sticky left-0 z-10 bg-white dark:bg-zinc-950';
const PIN_HEAD = 'sticky left-0 z-10 bg-zinc-50 dark:bg-zinc-900';

function lastLog(row: TeamRow, week: string): { text: string; stale: boolean } {
  const isCurrentWeek = week === dateParam(mondayOf(new Date()));
  const stale = isLogStale(row.lastLoggedDate, new Date(), isCurrentWeek);
  const last = parseDateParam(row.lastLoggedDate);
  if (!last) return { text: 'No log', stale };
  const sameWeek = dateParam(mondayOf(last)) === week;
  const text = last.toLocaleDateString('en-US', sameWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  return { text, stale };
}

/** Team overview (every signed-in user): everyone's Goal vs Done for the week; a row opens that person's board. A week
 *  step keeps the shown week on screen (dimmed) until the next one is in. */
export default function TeamTable({ week, onOpenUser }: { week: string; onOpenUser: (userId: string) => void }) {
  const { data, error, mutate, isLoading, isValidating } = useSWR(['team-report', week], () => api.getTeamReport(week), {
    keepPreviousData: true,
  });
  const stale = isLoading && !!data;
  // After a failed week step SWR still holds the previous week: that is not this week's answer.
  const current = useDataFor(week, data);

  if (error && (!data || !current)) {
    return <ErrorState title="Couldn't load the team" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  }
  if (!data) {
    return (
      <div className="table-wrap p-4" aria-busy="true">
        <span role="status" className="sr-only">Loading the team…</span>
        <SkeletonTable rows={5} />
      </div>
    );
  }
  if (!data.users.length) {
    return <EmptyState title="No teammates yet" description="People show up here once an admin approves their account." />;
  }

  const sum = (pick: (r: TeamRow) => number) => data.users.reduce((n, r) => n + pick(r), 0);

  return (
    <section className="table-wrap refresh-region p-0" aria-label="Team progress" aria-busy={stale || undefined} {...inertWhile(stale)}>
      <table className="w-full min-w-[560px] text-sm">
        <thead className="table-head">
          <tr>
            <th scope="col" className={`px-4 py-2 font-medium ${PIN_HEAD}`}>Teammate</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Bids</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Interviews</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Goals done</th>
            <th scope="col" className="px-3 py-2 font-medium">Last follow-up</th>
          </tr>
        </thead>
        <tbody>
          {data.users.map((row) => {
            const log = lastLog(row, week);
            return (
              <tr key={row.userId} className="table-row">
                {/* A real button opens the person; its ::after covers this pinned (sticky = positioned) cell only, so the row itself is not clickable. */}
                <th scope="row" className={`px-4 py-2 text-left font-medium ${PIN}`}>
                  <button type="button" onClick={() => onOpenUser(row.userId)}
                    className="text-left text-strong underline-offset-2 hover:underline focus-visible:outline-0 after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-sky-600 dark:focus-visible:after:outline-sky-400">
                    {row.name || row.email}
                  </button>
                  {!row.hasWeeklyPlan && <span className="ml-2 text-xs font-normal text-muted">no week goals</span>}
                </th>
                <td className="px-3 py-2 text-right">
                  <GoalDone done={row.done.bidsSelf + row.done.bidsBidder} goal={row.goal.bidsSelf + row.goal.bidsBidder} />
                </td>
                <td className="px-3 py-2 text-right">
                  <GoalDone
                    done={row.done.interviewsSelf + row.done.interviewsCaller}
                    goal={row.goal.interviewsSelf + row.goal.interviewsCaller}
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  {row.itemsTotal ? <GoalDone done={row.itemsDone} goal={row.itemsTotal} /> : <span className="text-muted">—</span>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {log.text}
                  {log.stale && (
                    <span className="ml-1 text-amber-700 dark:text-amber-300" title="No follow-up for over a working day">
                      ⚠<span className="sr-only"> no recent follow-up</span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-zinc-200 font-medium dark:border-zinc-800">
            <th scope="row" className={`px-4 py-2 text-left text-strong ${PIN}`}>Team</th>
            <td className="px-3 py-2 text-right">
              <GoalDone done={sum((r) => r.done.bidsSelf + r.done.bidsBidder)} goal={sum((r) => r.goal.bidsSelf + r.goal.bidsBidder)} />
            </td>
            <td className="px-3 py-2 text-right">
              <GoalDone
                done={sum((r) => r.done.interviewsSelf + r.done.interviewsCaller)}
                goal={sum((r) => r.goal.interviewsSelf + r.goal.interviewsCaller)}
              />
            </td>
            <td className="px-3 py-2" />
            <td className="px-3 py-2" />
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
