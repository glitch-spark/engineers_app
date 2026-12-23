import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import PageHeader from '../components/PageHeader';
import DayRail from '../components/report/DayRail';
import GoalGrid from '../components/report/GoalGrid';
import StandupPanel from '../components/report/StandupPanel';
import TeamTable from '../components/report/TeamTable';
import WeekNote from '../components/report/WeekNote';
import WeekStandup from '../components/report/WeekStandup';
import WeekGoalStrip from '../components/report/WeekGoalStrip';
import WeekStepper from '../components/WeekStepper';
import { SAVED, useUnsavedGuard } from '../components/LeaveGuard';
import { ErrorState, InlineError } from '../components/states';
import { inertWhile } from '../lib/motion';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { parseDateParam, weekLabel } from '../lib/reportWeek';
import { planView } from '../lib/planView';
import { dayStatus, standupClock, useStandupClock } from '../lib/standup';
import { addDays, dayDate, mondayOf } from '../lib/week';
import { interviewsOf, weekDates } from '../lib/weekSplit';
import { useTeamLookup } from '../lib/useFirstTeamMember';
import { useDataFor } from '../lib/useDataFor';

/** Query parameters to change; null takes one out. */
type Patch = Record<string, string | null>;

/** Plans, one page: a person's week goals, their days and the picked day's standup; or the team's week. The URL says which. */
export default function ReportPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [params] = useSearchParams();
  const { key, search: query } = useLocation();
  const navigate = useNavigate();
  const clock = useStandupClock();

  // Whichever form is open reports here: every change of the URL then asks first, Back and links included.
  const [dirty, setDirty] = useState(false);
  // The week note reports apart: both would overwrite one flag. Only the guard reads it; the standup's own uses of `dirty`
  // (below) stay about the standup form.
  const [noteDirty, setNoteDirty] = useState(false);
  const [noteFailed, setNoteFailed] = useState(false);
  // The note saves by itself, also when its week is left (unmount flush), so an in-app move never needs asking while a
  // save is pending or in flight; only a failed save can lose text. Closing the tab or leaving the route always asks.
  useUnsavedGuard(dirty || noteFailed, { query: true });
  useUnsavedGuard(noteDirty);

  // The date a URL without a week or day stands for. Read on every move, never at midnight, nor when a link leads to the
  // URL already shown (which asks nothing): that would switch the day or week under someone typing.
  const [start, setStart] = useState({ key, query, today: clock.today });
  if (start.key !== key) setStart({ key, query, today: dirty && start.query === query ? start.today : standupClock().today });

  const dateOf = (name: string) => (parseDateParam(params.get(name)) ? params.get(name) : null);
  const dayParam = dateOf('day');
  const week = mondayOf(dayParam ?? dateOf('week') ?? start.today);
  const day = dayParam ?? (week === mondayOf(start.today) ? start.today : week);
  const thisWeek = mondayOf(clock.today);
  const view = params.get('view');
  // Everyone reads the team's pages; only owners write (admins have no plan of their own and write none).
  const { viewUser, readOnly, teamView } = planView({ isAdmin, userId: user?.id, user: params.get('user'), view });
  const setup = isAdmin && teamView && view === 'setup';

  const search = (patch: Patch) => {
    const next = new URLSearchParams(params);
    // The shown week is written out: a move must not fall back on another week once midnight has passed. The old
    // Weekly / Daily `tab` goes.
    for (const [name, value] of Object.entries({ tab: null, week, ...patch })) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    return `?${next}`;
  };
  const go = (patch: Patch, state?: typeof SAVED) => navigate({ search: search(patch) }, { state });
  /** A link to another part of the page; the part already shown keeps its URL, so nothing is lost or asked. */
  const linkTo = (patch: Patch, current = false) => ({
    to: { search: current ? query : search(patch) },
    'aria-current': current ? 'page' as const : undefined,
  });
  const goWeek = (to: string) => go({ week: to, day: null });
  const openDay = (date: string) => go({ day: date });

  // A move can take the focused control away: back from the goal inputs focus goes to the button that opened them,
  // else to the page (as after a dialog).
  const editRef = useRef<HTMLButtonElement>(null);
  const shown = useRef({ key, setup });
  useEffect(() => {
    const before = shown.current;
    shown.current = { key, setup };
    const active = document.activeElement;
    if (before.key === key || setup || (active && active !== document.body && active.id !== 'main')) return;
    const main = document.getElementById('main');
    (before.setup ? editRef.current ?? main : main)?.focus({ preventScroll: true });
  }, [key, setup]);

  const who = viewUser ?? 'me';
  const weekKey = ['week-plan', week, who];
  // A week step keeps the shown week on screen (dimmed) until the next one is in: no skeleton flash, nothing moves.
  const weekQuery = useSWR(teamView ? null : weekKey, () => api.getWeekPlan(week, viewUser, clock.today), { keepPreviousData: true });
  const weekStale = weekQuery.isLoading && !!weekQuery.data;
  // After a failed step to another week or person SWR still holds the previous one's data: not the asked answer.
  const weekCurrent = useDataFor(weekKey, weekQuery.data);

  // The names for "Viewing <name>", for everyone (staff open teammates' pages too).
  const { data: usersData } = useTeamLookup();
  const viewedName = usersData?.users.find((u) => u._id === viewUser);

  /** A week's days on the rail: Mon-Sat, and Sunday when it is the asked day or has an entry. */
  const railDays = (plan: api.WeekPlan) => {
    const sunday = addDays(plan.weekStart, 6);
    const dates = weekDates(plan.weekStart);
    if (day === sunday || plan.days.some((d) => d.date === sunday)) dates.push(sunday);
    return dates.map((date) => {
      const entry = plan.days.find((d) => d.date === date);
      return {
        date,
        done: entry?.done.bidsSelf ?? 0,
        pace: entry?.pace ?? 0,
        interviews: entry ? interviewsOf(entry.done) : 0,
        missed: dayStatus({ date, submitted: !!entry?.submitted, late: !!entry?.late }, clock) === 'missed',
      };
    });
  };

  /** The goals and the days come from the week's read, so they load and fail together. */
  const weekPart = () => {
    if (weekQuery.error && (!weekQuery.data || !weekCurrent)) {
      return <ErrorState title="Couldn't load this week" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />;
    }
    if (!weekQuery.data) {
      return (
        <div className="space-y-4" aria-busy="true">
          <span role="status" className="sr-only">Loading the week…</span>
          <div aria-hidden="true" className="panel space-y-3 p-4">
            <div className="skeleton h-5 w-32 animate-pulse" />
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-8 w-full animate-pulse" />)}
          </div>
          <div aria-hidden="true" className="grid grid-cols-3 gap-2 md:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-20 animate-pulse rounded-lg" />)}
          </div>
        </div>
      );
    }
    // A week step keeps the shown week, its days included, on screen (dimmed, inert) until the next one is in.
    return (
      <div className="refresh-region space-y-4" aria-busy={weekStale || undefined} {...inertWhile(weekStale)}>
        {weekQuery.error && (
          <InlineError title="Couldn't refresh this week" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />
        )}
        <WeekGoalStrip week={weekQuery.data} today={clock.today}>
          {/* Keyed on the week and person, and only once that week is in: a step keeps the old week's data on screen meanwhile. */}
          {weekCurrent && <WeekNote
            key={`${week} ${who}`}
            week={week}
            weekKey={weekKey}
            text={weekQuery.data.recapNotes}
            readOnly={!!viewUser}
            onDirtyChange={(d, failed = false) => { setNoteDirty(d); setNoteFailed(d && failed); }}
          />}
          {/* Under the note, only for the week that is shown: the old week's goals are never editable under a new week. */}
          {weekCurrent && (
            <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <WeekStandup key={`${week} ${who}`} week={weekQuery.data} weekKey={weekKey} today={clock.today} readOnly={!!viewUser} />
            </div>
          )}
        </WeekGoalStrip>
        <DayRail days={railDays(weekQuery.data)} today={clock.today} selected={day} onSelect={openDay} />
      </div>
    );
  };

  const content = () => {
    if (setup) {
      return (
        <GoalGrid
          key={`${week} ${query}`}
          week={week}
          onDirtyChange={setDirty}
          onCancel={() => go({ view: null })}
          onSaved={() => go({ view: null }, SAVED)}
        />
      );
    }
    if (teamView) {
      // A name opens that person's page (read-only); the viewer's own name opens their own, editable one.
      return (
        <TeamTable
          week={week}
          onOpenUser={(id) => go({ user: id === user?.id ? null : id, view: null })}
          canEdit={isAdmin}
          onEdit={() => go({ view: 'setup' })}
          editRef={editRef}
        />
      );
    }
    // The standup is keyed on the query, as that is what the leave question guards: what was given up is gone at once,
    // also when the new URL shows the same day.
    return (
      <>
        {weekPart()}
        <StandupPanel key={query} date={day} userId={viewUser} readOnly={readOnly} onDirtyChange={setDirty} />
      </>
    );
  };

  const viewClass = (on: boolean) => `segmented-btn ${on ? 'segmented-btn-active-neutral' : ''}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Plans" />

      <div className="toolbar flex flex-wrap items-center gap-2">
        <WeekStepper
          label={`Week ${weekLabel(dayDate(week))}`}
          onPrev={() => goWeek(addDays(week, -7))}
          onNext={() => goWeek(addDays(week, 7))}
          canNext={week <= thisWeek}
          onThisWeek={week !== thisWeek ? () => goWeek(thisWeek) : undefined}
          loading={!teamView && weekStale}
        />
        {setup || viewUser ? (
          <span className="ml-auto flex items-center gap-2 text-sm">
            {/* Admins land on the team (no `view` needed); staff ask for it with `view=team`. */}
            <Link {...linkTo({ user: null, view: isAdmin ? null : 'team' })} className="link">← Team</Link>
            {viewUser && <span className="text-muted">Viewing {viewedName?.name || viewedName?.email || 'teammate'}</span>}
          </span>
        ) : !isAdmin && (
          <nav className="segmented ml-auto" aria-label="Whose plans">
            <Link {...linkTo({ user: null, view: null }, !teamView)} className={viewClass(!teamView)}>Mine</Link>
            <Link {...linkTo({ user: null, view: 'team' }, teamView)} className={viewClass(teamView)}>Team</Link>
          </nav>
        )}
      </div>

      {content()}
    </div>
  );
}
