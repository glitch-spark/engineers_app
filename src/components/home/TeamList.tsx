import { Link } from 'react-router-dom';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { TeamToday } from '../../api/endpoints';
import { zonedParts } from '../../lib/interviewTimezone';
import { inertWhile } from '../../lib/motion';
import { APP_TZ, appToday } from '../../lib/timezone';
import { dayLabel } from '../../lib/week';
import { vsPlan } from '../report/TeamTable';
import { EmptyState, ErrorState } from '../states';

type Person = TeamToday['people'][number];
const num = (n: number) => n.toLocaleString('en-US');
const ofTarget = (done: number, target?: number | null) => (target == null ? num(done) : `${num(done)} of ${num(target)}`);
const BADGE = { red: 'badge-danger', amber: 'badge-warning', green: 'badge-success' } as const;
/** Person, today's status, bids today, (to-dos,) week vs plan, waiting; stacked on a phone. */
const COLS = 'md:grid-cols-[minmax(7rem,1fr)_13rem_minmax(9rem,1.3fr)_8rem_5rem]';
const COLS_TODOS = 'md:grid-cols-[minmax(7rem,1fr)_13rem_minmax(9rem,1.3fr)_5rem_8rem_5rem]';

/** The team's day (admins only), shared by the list and the status beside a picked person's name. */
export const useTeamToday = (day: string, enabled: boolean) =>
  useSWR(enabled ? ['team-today', day] : null, () => api.getTeamToday(day), { keepPreviousData: true });

/** Today's bids count against their target from noon in the app's zone, as the server counts them. */
const bidsCount = (day: string) => day < appToday() || zonedParts(new Date(), APP_TZ).h >= 12;

/** Green to the server only because there is nothing to reach: the admin set no goal, so it is not "on track". */
const noTarget = (p: Person) => p.state === 'green' && !p.bids.target;

/** Why a person has their colour, in words. The colour is the server's (`GET /dashboard/team-today`). */
function reason(p: Person, day: string): string {
  if (p.state === 'red') return 'Interview not marked';
  if (p.state === 'green') return noTarget(p) ? 'No bid target' : 'On track';
  const bids = bidsCount(day) && p.bids.target !== null && p.bids.done < p.bids.target;
  const todos = p.todos.done < p.todos.total;
  return bids ? `Behind on bids${todos ? ', to-dos open' : ''}` : 'To-dos open';
}

export const TeamStatus = ({ person, day }: { person: Person; day: string }) => (
  <span className={`${noTarget(person) ? 'badge-neutral' : BADGE[person.state]} whitespace-nowrap`}>{reason(person, day)}</span>
);

/** The link of a person's row, so focus can come back to it from their page. */
export const teamRowId = (userId: string) => `team-${userId}`;

/**
 * An admin's Home with nobody picked: the whole team on the picked day, who needs attention first (the server's
 * order). A row is a link to the person's page. Bids today are against the day's catch-up pace (the person's Home
 * and standup show the same target); Week vs plan is Plans' pill, as of the day. `Waiting` is always as of now,
 * whatever the day.
 */
export default function TeamList({ day, team, to }: { day: string; team: ReturnType<typeof useTeamToday>; to: (userId: string) => string }) {
  const { data, error, isValidating, mutate } = team;
  const stale = !!data && data.day !== day; // another day's list, kept until this one arrives
  if (error && (!data || stale)) {
    return <ErrorState title="Couldn't load the team's day" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  }
  if (!data) {
    return (
      <section className="panel space-y-3 p-4" aria-busy="true">
        <span role="status" className="sr-only">Loading the team…</span>
        {Array.from({ length: 7 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-10 w-full animate-pulse" />)}
      </section>
    );
  }
  if (!data.people.length) return <EmptyState title="No team members yet" description="People you add on the Users page show up here." />;

  const shown = data.day;
  const count = (state: Person['state']) => data.people.filter((p) => p.state === state).length;
  const hasTodos = data.people.some((p) => p.todos.total > 0); // Plans has no to-dos any more; only older days do
  const cols = hasTodos ? COLS_TODOS : COLS;
  const none = data.people.filter(noTarget).length;
  const [red, amber, green] = [count('red'), count('amber'), count('green') - none];
  return (
    <section className="panel refresh-region overflow-hidden" aria-busy={stale || undefined} {...inertWhile(stale)}>
      <header className="flex flex-wrap items-center justify-between gap-2 p-4">
        <h2 className="text-base font-semibold text-heading">Team · {shown === appToday() ? 'Today, ' : ''}{dayLabel(shown)}</h2>
        <div className="flex flex-wrap gap-2">
          {red > 0 && <span className="badge-danger">{red} with {red === 1 ? 'an unmarked interview' : 'unmarked interviews'}</span>}
          {amber > 0 && <span className="badge-warning">{amber} with work left</span>}
          {green > 0 && <span className="badge-success">{green === data.people.length ? 'Everyone on track' : `${green} on track`}</span>}
          {none > 0 && <span className="badge-neutral">{none} with no bid target</span>}
        </div>
      </header>
      {/* Each row says its own labels to a screen reader; on a phone they are visible instead of these heads. */}
      <div aria-hidden="true" className={`hidden gap-4 bg-zinc-50 px-4 py-2 text-xs text-muted md:grid dark:bg-zinc-900 ${cols}`}>
        {['Person', 'Today', 'Bids today', ...(hasTodos ? ['To-dos'] : []), 'Week vs plan', 'Waiting'].map((h) => <span key={h}>{h}</span>)}
      </div>
      <ul aria-label="Team">
        {data.people.map((p) => {
          const { done, target } = p.bids;
          const bar = target !== null && done >= target ? 'bg-emerald-600' : bidsCount(shown) ? 'bg-amber-500' : 'bg-sky-600';
          const week = p.week && vsPlan(p.week.bidsWeekday, p.week.planSoFar, p.week.goal);
          return (
            <li key={p.userId} className="border-t border-zinc-100 dark:border-zinc-800">
              <Link
                id={teamRowId(p.userId)}
                to={to(p.userId)}
                className={`grid grid-cols-2 items-center gap-x-4 gap-y-1.5 px-4 py-3 text-sm text-body transition-colors hover:bg-zinc-50 focus-visible:-outline-offset-2 dark:hover:bg-zinc-900 ${cols}`}
              >
                <span className="min-w-0 break-words font-semibold text-strong">{p.name}</span>
                <span className="justify-self-end md:justify-self-start"><TeamStatus person={p} day={shown} /></span>
                <span className="col-span-2 tabular-nums md:col-span-1">
                  <span className="text-muted md:sr-only">Bids today </span>
                  <b className="font-semibold text-strong">{num(done)}</b>{target !== null && ` of ${num(target)}`}
                  {!!target && (
                    <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
                      <span className={`block h-full ${bar}`} style={{ width: `${Math.min(100, (done / target) * 100)}%` }} />
                    </span>
                  )}
                  {p.bids.self !== undefined && p.bids.bidder !== undefined && (
                    <span className="mt-1 block text-xs text-muted">
                      {' '}Self {ofTarget(p.bids.self, p.bids.selfTarget)} · Bidder {ofTarget(p.bids.bidder, p.bids.bidderTarget)}
                    </span>
                  )}
                </span>
                {hasTodos && <span className="tabular-nums"><span className="text-muted md:sr-only">To-dos </span>{p.todos.total ? `${p.todos.done} of ${p.todos.total}` : '–'}</span>}
                {/* on a phone two to a line: with a To-dos cell this one ends its line, else Waiting does */}
                <span className={hasTodos ? 'justify-self-end md:justify-self-start' : ''}><span className="text-xs text-muted md:sr-only">Week vs plan </span>{week ? <span className={`${week.badge} whitespace-nowrap`}>{week.text}</span> : <span className="text-muted">–</span>}</span>
                <span className={`tabular-nums ${hasTodos ? '' : 'justify-self-end md:justify-self-start'}`}><span className="text-muted md:sr-only">Waiting </span>{num(p.pending)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
