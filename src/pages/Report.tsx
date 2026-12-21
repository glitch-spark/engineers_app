import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import PageHeader from '../components/PageHeader';
import DayStrip from '../components/report/DayStrip';
import GoalGrid from '../components/report/GoalGrid';
import MyWeek from '../components/report/MyWeek';
import StandupPanel from '../components/report/StandupPanel';
import TeamStandups from '../components/report/TeamStandups';
import TeamTable from '../components/report/TeamTable';
import WeekGoalStrip from '../components/report/WeekGoalStrip';
import WeekStepper from '../components/WeekStepper';
import { SAVED, useUnsavedGuard } from '../components/LeaveGuard';
import { ErrorState, InlineError } from '../components/states';
import { inertWhile } from '../lib/motion';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { parseDateParam, weekLabel } from '../lib/reportWeek';
import { PLAN_KEYS, planView } from '../lib/planView';
import { dayStatus, STATUS_LABEL, standupClock, useStandupClock } from '../lib/standup';
import { addDays, dayDate, mondayOf } from '../lib/week';
import { weekDates } from '../lib/weekSplit';
import { useTeamLookup } from '../lib/useFirstTeamMember';
import { useDataFor } from '../lib/useDataFor';

/** Query parameters to change; null takes one out. */
type Patch = Record<string, string | null>;

/** Plans: the week's goals and plan (Weekly) and the standups (Daily), for one person or the team. The URL says which. */
export default function ReportPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [params] = useSearchParams();
  const { key, search: query } = useLocation();
  const navigate = useNavigate();
  const { mutate } = useSWRConfig();
  const clock = useStandupClock();

  // Whichever form is open reports here: every change of the URL then asks first, Back and links included.
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty, { query: true });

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
  const { viewUser, readOnly, teamView, tab } = planView({
    isAdmin, userId: user?.id, user: params.get('user'), view, tab: params.get('tab'), day: dayParam,
  });
  const setup = isAdmin && teamView && view === 'setup';

  const search = (patch: Patch) => {
    const next = new URLSearchParams(params);
    // The shown tab and week are written out: a move must not fall back on another week once midnight has passed.
    for (const [name, value] of Object.entries({ tab: tab === 'daily' ? tab : null, week, ...patch })) {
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
  const openDay = (date: string) => go({ tab: 'daily', day: date });
  // Switching tabs keeps the week, the person and Mine / Team, but not the goal inputs.
  const tabLink = (to: 'weekly' | 'daily') =>
    linkTo({ tab: to === 'daily' ? to : null, day: null, ...(setup ? { view: null } : {}) }, to === tab);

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

  const saveWeek = async (body: api.MyWeekInput) => {
    await api.putWeekPlan(week, body);
    void mutate((k) => Array.isArray(k) && PLAN_KEYS.includes(k[0]));
  };

  // The names for "Viewing <name>", for everyone (staff open teammates' pages too).
  const { data: usersData } = useTeamLookup();
  const viewedName = usersData?.users.find((u) => u._id === viewUser);

  /** One person's days with their standup status; no status until the asked week is in. */
  const personDays = () => {
    const days = weekCurrent ? weekQuery.data?.days : undefined;
    const sunday = addDays(week, 6);
    const dates = weekDates(week);
    if (day === sunday || days?.some((d) => d.date === sunday)) dates.push(sunday);
    return dates.map((date) => {
      const entry = days?.find((d) => d.date === date);
      const status = days ? dayStatus({ date, submitted: !!entry?.submitted, late: !!entry?.late }, clock) : null;
      return { date, note: status ? STATUS_LABEL[status] : '' };
    });
  };

  // The forms are keyed on the query, as that is what the leave question guards: what was given up is gone at once, also
  // when the new URL shows the same week or day.
  const daily = () => (teamView ? <TeamStandups date={day} onSelectDay={openDay} /> : (
    <>
      <DayStrip days={personDays()} selected={day} onSelect={openDay} />
      {weekQuery.error && (!weekQuery.data || !weekCurrent) && (
        <InlineError title="Couldn't load this week's standups" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />
      )}
      <StandupPanel key={query} date={day} userId={viewUser} readOnly={readOnly} onDirtyChange={setDirty} />
    </>
  ));

  const weekly = () => {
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
    if (weekQuery.error && (!weekQuery.data || !weekCurrent)) {
      return <ErrorState title="Couldn't load this week" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />;
    }
    if (!weekQuery.data) {
      return (
        <div className="panel space-y-3 p-4" aria-busy="true">
          <span role="status" className="sr-only">Loading the week plan…</span>
          <div aria-hidden="true" className="flex items-center gap-3">
            <div className="skeleton h-9 w-9 animate-pulse rounded-lg" />
            <div className="skeleton h-5 w-32 animate-pulse" />
          </div>
          {Array.from({ length: 4 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-8 w-full animate-pulse" />)}
        </div>
      );
    }
    return (
      <div className="refresh-region space-y-4" aria-busy={weekStale || undefined} {...inertWhile(weekStale)}>
        {weekQuery.error && (
          <InlineError title="Couldn't refresh this week" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />
        )}
        <WeekGoalStrip week={weekQuery.data} today={clock.today} />
        <MyWeek key={query} week={weekQuery.data} readOnly={readOnly} onSave={saveWeek} onOpenDay={openDay} onDirtyChange={setDirty} />
      </div>
    );
  };

  const tabClass = (on: boolean) => `tab-nav-link ${on ? 'tab-nav-link-active' : 'tab-nav-link-inactive'}`;
  const viewClass = (on: boolean) => `segmented-btn ${on ? 'segmented-btn-active-neutral' : ''}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Plans" />

      <nav className="tab-nav" aria-label="Plan period">
        <Link {...tabLink('weekly')} className={tabClass(tab === 'weekly')}>Weekly</Link>
        <Link {...tabLink('daily')} className={tabClass(tab === 'daily')}>Daily</Link>
      </nav>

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

      {tab === 'daily' ? daily() : weekly()}
    </div>
  );
}
