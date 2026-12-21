import { useEffect, useId, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import Select from '../components/Select';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import MyHome from '../components/home/MyHome';
import TeamList, { TeamStatus, teamRowId, useTeamToday } from '../components/home/TeamList';
import WeekStepper from '../components/WeekStepper';
import { InlineError } from '../components/states';
import { useAuth } from '../auth/useAuth';
import { addDays, dayDate, dayLabel, mondayOf, monthDay, todayInputValue } from '../lib/week';
import { appToday } from '../lib/timezone';
import { teamMembersAZ, useTeamLookup } from '../lib/useFirstTeamMember';

/** Sunday counts as the Saturday before it: the page shows working weeks (Mon–Sat). */
const workday = (iso: string) => (dayDate(iso).getDay() === 0 ? addDays(iso, -1) : iso);

/**
 * The day the page shows, kept in the URL as `?day=YYYY-MM-DD` (absent = today; `yesterday` from old links still
 * works; a day in the future or one that is no date falls back to today). `home` is where "Back to today" returns:
 * today, or on a Sunday the Saturday of the week just ended.
 */
function usePickedDay() {
  const [params, setParams] = useSearchParams();
  const today = appToday();
  const home = workday(today);
  const raw = params.get('day') ?? '';
  const asked = raw === 'yesterday' ? addDays(today, -1)
    : /^\d{4}-\d{2}-\d{2}$/.test(raw) && todayInputValue(dayDate(raw)) === raw && raw <= today ? raw : today;
  const patch = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  return { params, patch, today, home, day: workday(asked), pickDay: (d: string) => patch({ day: d === home ? null : d }) };
}

const FIELD_LABEL = 'form-label mb-1 block'; // as FilterField's, for a control that is a group of buttons

/**
 * The Week and Day filters and Back to today: step back any number of weeks (never past the current one), then one
 * of the week's six days (Mon–Sat); a day still to come cannot be picked. Picking a week picks its Saturday, or today in the
 * current week. The week stepper is the app's one week navigator (`WeekStepper`).
 */
function WeekAndDay({ today, home, day, pickDay }: { today: string; home: string; day: string; pickDay: (day: string) => void }) {
  const id = useId();
  const monday = mondayOf(day);
  const current = monday === mondayOf(home);
  const nextMonday = addDays(monday, 7);
  return (
    <>
      <div role="group" aria-labelledby={`${id}w`}>
        <span id={`${id}w`} className={FIELD_LABEL}>Week</span>
        <WeekStepper
          className="h-[38px]"
          label={`${monthDay(monday)} – ${monthDay(addDays(monday, 5))}`}
          onPrev={() => pickDay(addDays(monday, -2))}
          onNext={() => pickDay(nextMonday === mondayOf(home) ? home : addDays(nextMonday, 5))}
          canNext={!current}
        />
      </div>
      <div role="radiogroup" aria-labelledby={`${id}d`}>
        <span id={`${id}d`} className={FIELD_LABEL}>Day</span>
        {/* The six days wrap on a phone instead of widening the page. */}
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const date = addDays(monday, i);
            return (
              <label key={date} className="relative">
                <input
                  type="radio" name={`${id}day`} value={date} className="peer sr-only" aria-label={dayLabel(date)}
                  aria-current={date === today ? 'date' : undefined} checked={date === day} disabled={date > today} onChange={() => pickDay(date)}
                />
                <span
                  data-control
                  className="flex h-[38px] min-w-[3.25rem] cursor-pointer items-center justify-center gap-1 rounded-xl border border-field bg-white px-2.5 text-xs text-muted shadow-sm dark:bg-zinc-900 peer-checked:border-zinc-900 peer-checked:bg-zinc-900 peer-checked:text-zinc-300 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-600 dark:peer-focus-visible:ring-sky-400 peer-disabled:cursor-default peer-disabled:opacity-40 dark:peer-checked:border-zinc-100 dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-600"
                >
                  {date === today ? 'Today' : dayDate(date).toLocaleDateString('en-US', { weekday: 'short' })}
                  <b className="text-sm">{dayDate(date).getDate()}</b>
                </span>
              </label>
            );
          })}
        </div>
      </div>
      {day !== home && <button type="button" className="btn-outline ml-auto" onClick={() => pickDay(home)}>Back to today</button>}
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Home" />
      <PeopleHome />
    </div>
  );
}

/**
 * Home is one person at a time, picked with a User filter at the top like the other pages (user,
 * 2026-11-21: no Me / Team switch, no list down the side, no Team totals table for now). The person (`?user=`) and
 * the day (`?day=`) sit in the URL; the names come from the shared team lookup.
 *
 * An admin has no Home of their own: with nobody picked they see the whole team's day (`TeamList`), always on
 * arrival (user, 2026-12-21: the last person picked is not remembered), and a row or the filter opens a person.
 * Anyone else (user, 2026-11-24) lands on their own Home, themselves picked, and can pick anyone to read their Home
 * read-only on any day; picking themselves (or Clear) goes back to their own.
 */
function PeopleHome() {
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const userId = useId();
  const { params, patch, today, home, day, pickDay } = usePickedDay();
  const lookup = useTeamLookup();
  const people = teamMembersAZ(lookup.data?.users).map((u) => ({ value: u._id, label: u.name?.trim() || u.email?.trim() || 'Unnamed' }));
  const asked = params.get('user') || '';
  const self = !admin && (!asked || asked === user?.id);
  const picked = self ? user?.id ?? '' : asked;
  const pickedName = people.find((p) => p.value === picked)?.label ?? '';
  const team = useTeamToday(day, admin);
  const status = team.data?.day === day ? team.data.people.find((p) => p.userId === picked) : undefined;
  const search = (user: string) => {
    const next = new URLSearchParams(params);
    if (user) next.set('user', user);
    else next.delete('user');
    return `?${next}`;
  };
  // Opening a person from the list (or going back) removes the link that had focus: put it on the person's name, or
  // back on their row. A pick in the User filter keeps its focus.
  const nameRef = useRef<HTMLHeadingElement>(null);
  const before = useRef(picked);
  useEffect(() => {
    if (before.current === picked) return;
    if (document.activeElement === document.body) (picked ? nameRef.current : document.getElementById(teamRowId(before.current)))?.focus();
    before.current = picked;
  }, [picked]);

  return (
    <>
      <FilterBar canClear={!self && (!!picked || day !== home)} onClear={() => patch({ user: null, day: null })}>
        <FilterField label="User" htmlFor={userId} width="w-52">
          {lookup.error && !lookup.data ? (
            <InlineError title="Couldn't load the team" onRetry={() => void lookup.mutate()} retrying={lookup.isValidating} />
          ) : (
            <Select
              id={userId}
              value={picked}
              // themselves: their own Home, nothing in the URL (its day too: their own Home is today's)
              onChange={(next) => patch(!admin && next === user?.id ? { user: null, day: null } : { user: next || null })}
              disabled={!lookup.data}
              options={[
                ...(admin ? [{ value: '', label: 'Whole team' }] : []),
                ...people,
                // a linked person the lookup doesn't list (yet) still shows as picked
                ...(picked && !people.some((p) => p.value === picked) ? [{ value: picked, label: self ? 'Me' : 'This person' }] : []),
              ]}
            />
          )}
        </FilterField>
        {!self && <WeekAndDay today={today} home={home} day={day} pickDay={pickDay} />}
      </FilterBar>
      {admin && picked && (
        <div>
          <Link to={search('')} className="link-inline min-h-[24px] text-sm"><span aria-hidden>←</span> Whole team</Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h2 ref={nameRef} tabIndex={-1} className="text-lg font-semibold text-heading">{pickedName || 'This person'}</h2>
            {status && <TeamStatus person={status} day={day} />}
          </div>
        </div>
      )}
      {self ? <MyHome /> : picked ? (
        // the person's own Home, read for them, on the picked day (user, 2026-11-21: one view, no switch)
        <MyHome key={picked} userId={picked} day={day} readOnly={!admin} />
      ) : (
        <TeamList day={day} team={team} to={search} />
      )}
    </>
  );
}
