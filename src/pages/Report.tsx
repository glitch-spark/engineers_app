import { useCallback, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import PageHeader from '../components/PageHeader';
import DayPanel from '../components/report/DayPanel';
import DayRow from '../components/report/DayRow';
import SetupGrid from '../components/report/SetupGrid';
import TeamTable from '../components/report/TeamTable';
import WeekPanel from '../components/report/WeekPanel';
import WeekGoalCard from '../components/report/WeekGoalCard';
import WeekStepper from '../components/WeekStepper';
import { ErrorState } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { inertWhile } from '../lib/motion';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { addDays, dateParam, mondayOf, parseDateParam, parseWeekParam, weekLabel } from '../lib/reportWeek';
import { planView } from '../lib/planView';
import { useTeamLookup } from '../lib/useFirstTeamMember';
import { useDataFor } from '../lib/useDataFor';

const LEAVE = {
  title: 'Leave without publishing?',
  body: 'Your changes to this week will be lost.',
  confirmLabel: 'Leave',
  tone: 'danger',
} as const;

export default function ReportPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { mutate } = useSWRConfig();
  const [confirm, confirmDialog] = useConfirmDialog();

  // `?day=` (the Slack post's link) opens that day, on its own week unless `week` says otherwise.
  const dayParam = parseDateParam(params.get('day')) ? params.get('day') : null;
  const monday = parseWeekParam(params.get('week') ?? dayParam);
  const week = dateParam(monday);
  const currentMonday = mondayOf(new Date());
  const canGoNext = monday < addDays(currentMonday, 7);
  // Everyone reads the team's boards; only owners write (admins have no board of their own and write nothing).
  const { viewUser, readOnly, teamView } = planView({
    isAdmin, userId: user?.id, user: params.get('user'), view: params.get('view'),
  });
  const today = dateParam(new Date());
  // Admins plan everyone's week in one grid; anyone else asking for it gets their usual page.
  const setup = isAdmin && teamView && params.get('view') === 'setup';
  const [gridDirty, setGridDirty] = useState(false);
  // The grid remounts per week and unmounts off setup: unpublished edits would vanish silently, so ask first.
  const mayLeave = async () => !setup || !gridDirty || confirm(LEAVE);

  const setParam = useCallback(
    (patch: Record<string, string | null>) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('tab');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );
  const goWeek = async (w: string | null) => {
    if (await mayLeave()) setParam({ week: w });
  };

  const showBoard = !teamView;
  const who = viewUser ?? 'me';
  const weekKey = ['week-plan', week, who];
  const daysKey = ['day-plans', week, who];
  // A week step keeps the shown week on screen (dimmed) until the next one is in: no skeleton flash, nothing moves.
  const weekQuery = useSWR(showBoard ? weekKey : null, () => api.getWeekPlan(week, viewUser, today), { keepPreviousData: true });
  const daysQuery = useSWR(showBoard ? daysKey : null, () => api.getDayPlans(week, viewUser), { keepPreviousData: true });
  const weekStale = weekQuery.isLoading && !!weekQuery.data;
  // After a failed step to another week or person SWR still holds the previous one's data: not the asked answer.
  const weekCurrent = useDataFor(weekKey, weekQuery.data);
  const daysCurrent = useDataFor(daysKey, daysQuery.data);
  const daysStale = daysQuery.isLoading && !!daysQuery.data;

  // Admins land on the team table (no `view` needed); staff ask for it with `view=team`.
  const teamLink = isAdmin ? `/plans?week=${week}` : `/plans?week=${week}&view=team`;

  const [openDay, setOpenDay] = useState<string | null>(dayParam);
  const [weekOpen, setWeekOpen] = useState(false);

  const refresh = () => {
    mutate(weekKey);
    mutate(daysKey);
  };

  // The names for "Viewing <name>", for everyone (staff open teammates' boards too).
  const { data: usersData } = useTeamLookup();
  const viewedName = usersData?.users.find((u) => u._id === viewUser);

  return (
    <div className="space-y-4">
      <PageHeader title="Plans" />

      <div className="toolbar flex flex-wrap items-center gap-2">
        <WeekStepper
          label={`Week ${weekLabel(monday)}`}
          onPrev={() => void goWeek(dateParam(addDays(monday, -7)))}
          onNext={() => void goWeek(dateParam(addDays(monday, 7)))}
          canNext={canGoNext}
          onThisWeek={week !== dateParam(currentMonday) ? () => void goWeek(null) : undefined}
          loading={showBoard && (weekStale || daysStale)}
        />
        {setup ? (
          <Link
            to={teamLink}
            className="link ml-auto text-sm"
            onClick={(e) => {
              if (!gridDirty) return;
              e.preventDefault();
              void mayLeave().then((ok) => ok && navigate(teamLink));
            }}
          >
            ← Team
          </Link>
        ) : isAdmin && teamView ? (
          <Link to={`/plans?week=${week}&view=setup`} className="btn ml-auto text-sm">Plan the week</Link>
        ) : viewUser ? (
          <span className="ml-auto flex items-center gap-2 text-sm">
            <Link to={teamLink} className="link">← Team</Link>
            <span className="text-muted">Viewing {viewedName?.name || viewedName?.email || 'teammate'}</span>
          </span>
        ) : !isAdmin && (
          // Staff: their own board or the team table.
          <nav className="segmented ml-auto" aria-label="Plan view">
            <Link
              to={`/plans?week=${week}`}
              aria-current={teamView ? undefined : 'page'}
              className={`segmented-btn ${teamView ? '' : 'segmented-btn-active-neutral'}`}
            >
              My plan
            </Link>
            <Link
              to={teamLink}
              aria-current={teamView ? 'page' : undefined}
              className={`segmented-btn ${teamView ? 'segmented-btn-active-neutral' : ''}`}
            >
              Team
            </Link>
          </nav>
        )}
      </div>

      {setup ? (
        <SetupGrid key={week} week={week} onDirtyChange={setGridDirty} />
      ) : !showBoard ? (
        // A row opens that person's board (read-only); the viewer's own row opens their own, editable one.
        <TeamTable week={week} onOpenUser={(id) => setParam({ user: id === user?.id ? null : id, view: null })} />
      ) : (
        <>
          {weekQuery.error && (!weekQuery.data || !weekCurrent) ? (
            <ErrorState title="Couldn't load this week" error={weekQuery.error} onRetry={() => void weekQuery.mutate()} retrying={weekQuery.isValidating} />
          ) : !weekQuery.data ? (
            // Shaped like the one Week plan card it stands for.
            <div className="panel space-y-3 p-4" aria-busy="true">
              <span role="status" className="sr-only">Loading the week plan…</span>
              <div aria-hidden="true" className="flex items-center gap-3">
                <div className="skeleton h-9 w-9 animate-pulse rounded-lg" />
                <div className="skeleton h-5 w-32 animate-pulse" />
              </div>
              {Array.from({ length: 4 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-8 w-full animate-pulse" />)}
            </div>
          ) : (
            <div className="refresh-region" aria-busy={weekStale || undefined} {...inertWhile(weekStale)}>
              <WeekGoalCard week={weekQuery.data} canEdit={!readOnly} adminEdit={isAdmin && !!viewUser} today={today} onOpen={() => setWeekOpen(true)} onOpenDay={setOpenDay} />
            </div>
          )}

          {daysQuery.error && (!daysQuery.data || !daysCurrent) ? (
            <ErrorState title="Couldn't load the days" error={daysQuery.error} onRetry={() => void daysQuery.mutate()} retrying={daysQuery.isValidating} />
          ) : !daysQuery.data ? (
            <div className="panel space-y-2 p-4" aria-busy="true">
              <span role="status" className="sr-only">Loading the days…</span>
              {Array.from({ length: 6 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-10 w-full animate-pulse" />)}
            </div>
          ) : (
            <section className="panel refresh-region p-2" aria-label="Days" aria-busy={daysStale || undefined} {...inertWhile(daysStale)}>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {daysQuery.data.days.map((day) => (
                  <DayRow
                    key={day.date}
                    day={day}
                    profiles={daysQuery.data?.profiles}
                    today={today}
                    canEdit={!readOnly}
                    onOpen={() => setOpenDay(day.date)}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {openDay && (
        <DayPanel
          date={openDay}
          userId={viewUser}
          readOnly={readOnly}
          open
          onClose={() => {
            setOpenDay(null);
            if (dayParam) setParam({ day: null });
          }}
          onSaved={refresh}
        />
      )}
      {weekOpen && (
        <WeekPanel
          weekStart={week}
          userId={viewUser}
          mode={!viewUser ? 'own' : isAdmin ? 'admin' : 'view'}
          open
          onClose={() => setWeekOpen(false)}
          onSaved={refresh}
        />
      )}
      {confirmDialog}
    </div>
  );
}
