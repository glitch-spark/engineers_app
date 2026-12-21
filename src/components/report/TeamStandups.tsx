import type { ReactNode } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { TeamDay, TeamDayPerson } from '../../api/endpoints';
import { cleanNote } from '../../lib/bullets';
import { inertWhile } from '../../lib/motion';
import { dayStatus, isSunday, useStandupClock, type StandupClock } from '../../lib/standup';
import { useDataFor } from '../../lib/useDataFor';
import { addDays, dayLabel, mondayOf } from '../../lib/week';
import { SkeletonText } from '../LoadingSpinner';
import { EmptyState, ErrorState, InlineError, RefreshSpinner } from '../states';
import DayStrip from './DayStrip';
import { StandupAnswers, StandupBadge } from './StandupPanel';

const fmt = (n: number) => n.toLocaleString('en-US');
const nameOf = (p: TeamDayPerson) => p.name || 'Unnamed teammate';
const hasBlocker = (p: TeamDayPerson) => p.submitted && cleanNote(p.blockers) !== '';
/** Blockers first, then posted, then not posted. */
const rank = (p: TeamDayPerson) => (hasBlocker(p) ? 0 : p.submitted ? 1 : 2);

function numbers(p: TeamDayPerson): string {
  const bids = p.planned > 0 ? `${fmt(p.bids)} of ${fmt(p.planned)} bids` : `${fmt(p.bids)} bids`;
  return `${bids}, ${fmt(p.bidderBids)} bidder bids, ${fmt(p.interviews)} ${p.interviews === 1 ? 'interview' : 'interviews'}`;
}

/** Who is still to post, once the day's standup is open; or that everyone has. */
function Waiting({ team: { day, people }, clock }: { team: TeamDay; clock: StandupClock }) {
  const waiting = people.filter((p) => !p.submitted);
  if (!people.length) return null;
  if (!waiting.length) return <span className="badge-success">Everyone posted</span>;
  const open = !isSunday(day) && (day < clock.today || (day === clock.today && clock.open));
  return open && <p className="min-w-0 break-words text-sm text-muted">Waiting for {waiting.map(nameOf).join(', ')}</p>;
}

function People({ team: { day, people }, clock }: { team: TeamDay; clock: StandupClock }) {
  if (!people.length) return <EmptyState compact title="No teammates yet" description="People show up here once an admin approves their account." />;
  if (day > clock.today) {
    return <p className="px-4 pb-4 text-sm text-muted">{isSunday(day) ? 'No standup is needed on a Sunday.' : 'Standups come in at the end of the day.'}</p>;
  }
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {people.toSorted((a, b) => rank(a) - rank(b)).map((p) => (
        <li key={p.userId} className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="card-title min-w-0 break-words">{nameOf(p)}</h3>
            <StandupBadge status={dayStatus({ date: day, submitted: p.submitted, late: p.late }, clock)} />
            {hasBlocker(p) && <span className="badge-warning">Has a blocker</span>}
            <p className="text-xs tabular-nums text-muted sm:ml-auto">{numbers(p)}</p>
          </div>
          {p.submitted && <StandupAnswers notes={p.notes} blockers={p.blockers} next={p.next} />}
        </li>
      ))}
    </ul>
  );
}

/** Everyone's standups for a day, under the days of its week. One request per day: it also counts the whole week. */
export default function TeamStandups({ date, onSelectDay }: { date: string; onSelectDay: (date: string) => void }) {
  const clock = useStandupClock();
  // A step to another day keeps the shown one on screen (dimmed, under its own date) until the next is in.
  const key = ['team-day', date];
  const { data, error, isValidating, mutate } = useSWR(key, () => api.getTeamDay(date), { keepPreviousData: true });
  const stale = !useDataFor(key, data);

  const note = (d: string) => {
    if (isSunday(d)) { // not in the week's counts: only its own answer knows
      const posted = data?.day === d ? data.people.filter((p) => p.submitted).length : 0;
      return posted ? `${posted} posted` : '';
    }
    if (d > clock.today) return 'Upcoming';
    const posted = data?.weekPosted[d]; // absent while another week is still on screen
    return posted === undefined || !data?.people.length ? '' : `${posted} of ${data.people.length} posted`;
  };
  const monday = mondayOf(date);
  const days = [0, 1, 2, 3, 4, 5].map((n) => addDays(monday, n));
  if (isSunday(date)) days.push(date);

  let body: ReactNode;
  if (error && (!data || stale)) {
    body = <ErrorState title="Couldn't load the standups" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  } else if (!data) {
    body = (
      <div className="panel p-4" aria-busy="true">
        <span role="status" className="sr-only">Loading standups…</span>
        <SkeletonText lines={6} />
      </div>
    );
  } else {
    body = (
      <section className="panel" aria-labelledby="team-standups-title">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <div className="flex items-center gap-2">
            <h2 id="team-standups-title" className="section-title">{dayLabel(data.day)} standups</h2>
            {stale && <RefreshSpinner label="Loading standups…" />}
          </div>
          <Waiting team={data} clock={clock} />
        </div>
        {error && (
          <InlineError className="px-4 pb-4" title="Couldn't refresh the standups" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        )}
        <div className="refresh-region" aria-busy={stale || undefined} {...inertWhile(stale)}>
          <People team={data} clock={clock} />
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <DayStrip days={days.map((d) => ({ date: d, note: note(d) }))} selected={date} onSelect={onSelectDay} />
      {body}
    </div>
  );
}
