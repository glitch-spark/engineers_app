import { useMemo } from 'react';
import useSWR from 'swr';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as api from '../../api/endpoints';
import Button from '../../components/Button';
import Segmented from '../../components/Segmented';
import Spinner from '../../components/Spinner';
import { ErrorState } from '../../components/states';
import type { InterviewRoundRow } from '../../api/endpoints';
import type { Interview } from '../../components/interview/types';
import { monthGrid, rangeFor, weekDays } from '../../lib/calendarLayout';
import {
  calendarFromFilters,
  dayKey,
  filtersForCalendar,
  roundsQuery,
  stepCalendar,
  summaryQuery,
  type InterviewFilters,
} from '../../lib/interviewFilters';
import CalendarAgenda from './CalendarAgenda';
import CalendarMonth from './CalendarMonth';
import CalendarWeek from './CalendarWeek';
import InterviewTotals from './InterviewTotals';
import { parseLocalDate, rangeLabel, toEvents } from './calendarShared';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { toWall } from '../../lib/interviewTimezone';
import { useCallers } from '../../lib/useCallers';
import { callerChipClass, callerInitials, callerLabel, isUnassigned } from '../../lib/callerColors';

/** Week (default) and Month calendar of rounds; click a round to edit it, a slot to create one.
 * `callers`: the Caller interviews calendar — every user's caller rounds, coloured by caller. */
export default function InterviewsCalendar({
  filters,
  update,
  onOpenRound,
  onNew,
  callers = false,
}: {
  filters: InterviewFilters;
  update: (patch: Partial<InterviewFilters>) => void;
  onOpenRound: (iv: Interview, roundId: string) => void;
  onNew: (prefill: { date: string; time?: string }) => void;
  callers?: boolean;
}) {
  const { tz } = useInterviewTimezone();
  const { byId } = useCallers();
  // One Date range drives both views: the calendar shows the period it names, and its own ‹ › Today and Week | Month
  // write that range back (a named preset when it matches, else Custom), so the bar's label and the grid stay in step.
  // Where they differ (the bar says This year, the grid is one month; or a 2-week range, shown as the month it starts
  // in) the grid keeps showing what it always has. An invalid Custom range shows nothing until it is fixed.
  const today = dayKey(toWall(new Date(), tz));
  const shown = calendarFromFilters(filters, today);
  const valid = shown !== null;
  const { view, anchor: anchorKey } = shown ?? { view: 'week' as const, anchor: today };
  const anchor = parseLocalDate(anchorKey);
  const days = useMemo(() => (view === 'week' ? weekDays(anchor) : monthGrid(anchor)), [view, anchorKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const showPeriod = (v: 'week' | 'month', key: string) => update(filtersForCalendar(v, key, today));
  const range = rangeFor(view, anchor);
  const query = roundsQuery(filters, range, tz, { callers });
  const { data, error, isLoading, isValidating, mutate } = useSWR(valid ? ['interview-rounds', JSON.stringify(query)] : null, () => api.listInterviewRounds(query), {
    keepPreviousData: true,
  });
  // A failed request shows the error, never an empty week (that reads as "no interviews").
  const failed = valid && !!error && !isLoading;
  const events = useMemo(() => {
    const base = toEvents(valid ? data?.rounds ?? [] : [], tz);
    return callers ? base.map((e) => ({ ...e, cls: callerChipClass(e.row, byId), detail: isUnassigned(e.row) ? callerLabel(e.row) : `${callerInitials(callerLabel(e.row))} ${callerLabel(e.row)}` })) : base;
  }, [data, valid, tz, callers, byId]);
  // First load, or a period / filter not fetched yet (the previous one stays dimmed underneath).
  const loading = isLoading;

  const open = (row: InterviewRoundRow) => {
    const iv = data?.interviews?.[row.interviewId] as unknown as Interview | undefined;
    if (iv) onOpenRound(iv, row.roundId);
  };
  const newAt = (date: string, time?: string) => onNew({ date, time });
  const go = (dir: -1 | 1) => update(stepCalendar(view, anchorKey, dir, today));
  // Filters that hide rounds inside the period shown (the date range is the period itself, the User whose calendar it is).
  const narrowed = !!(filters.region || filters.stage || filters.status || filters.q.trim() || filters.profile
    || filters.owner || filters.caller);
  // Clears those and keeps the period, so the grid doesn't jump back to this week.
  const clearFilters = () => update({
    region: undefined, stage: undefined, status: undefined, q: undefined, profile: undefined, owner: undefined, caller: undefined,
  });

  return (
    <div className="space-y-3">
      {/* The same days and filters as the grid below (a month counts its whole 6-week grid). */}
      <InterviewTotals query={summaryQuery(valid ? query : null, { callers, exclusiveTo: true })} status={filters.status} onStatus={(status) => update({ status })} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <button type="button" className="btn-icon" onClick={() => go(-1)} aria-label={`Previous ${view}`}><ChevronLeft size={16} aria-hidden /></button>
          <button type="button" className="btn-outline btn-sm" onClick={() => showPeriod(view, today)}>Today</button>
          <button type="button" className="btn-icon" onClick={() => go(1)} aria-label={`Next ${view}`}><ChevronRight size={16} aria-hidden /></button>
          <h2 className="ml-2 min-w-0 truncate text-sm font-semibold tabular-nums" aria-live="polite">{rangeLabel(view, days, anchor)}</h2>
          {isValidating && !loading && (
            <span role="status" className="ml-2 inline-flex items-center">
              <Spinner size="sm" className="text-sky-600 dark:text-sky-400" /><span className="sr-only">Refreshing</span>
            </span>
          )}
          {/* Said next to the period, so an empty grid isn't mistaken for a failed one (and nothing moves). */}
          {valid && !loading && !failed && events.length === 0 && (
            <>
              <span role="status" className="ml-2 text-sm text-muted">
                {narrowed
                  ? `No ${callers ? 'caller rounds' : 'rounds'} match these filters`
                  : callers ? `No caller rounds this ${view}` : `No rounds this ${view}`}
              </span>
              {narrowed && <Button variant="outline" size="sm" className="ml-2" onClick={clearFilters}>Clear filters</Button>}
            </>
          )}
        </div>
        <Segmented
          hideLabel
          size="sm"
          label="Calendar view"
          value={view}
          options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]}
          onChange={(v) => showPeriod(v, anchorKey)}
        />
      </div>

      {!valid && (
        <p className="panel p-4 text-center text-sm text-muted">Pick a valid date range to see the calendar.</p>
      )}
      {failed ? (
        <ErrorState title="Couldn't load the calendar" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : (
        <div className="relative" aria-busy={loading} hidden={!valid}>
          {view === 'week' ? (
            <>
              {/* Seven time columns need room: below md the week is a list of days. */}
              <div className="hidden md:block"><CalendarWeek days={days} events={events} tz={tz} onOpen={open} onNew={newAt} /></div>
              <div className="md:hidden"><CalendarAgenda days={days} events={events} onOpen={open} onNew={newAt} /></div>
            </>
          ) : (
            <>
              <div className="hidden sm:block">
                <CalendarMonth days={days} anchor={anchor} events={events} tz={tz} onOpen={open} onNew={newAt}
                  onShowWeek={(date) => showPeriod('week', date)} />
              </div>
              {/* Seven 39 px columns don't fit a phone: the month as a list of the days that have rounds. */}
              <div className="sm:hidden">
                <CalendarAgenda days={days} events={events} onOpen={open} onNew={newAt} onlyDaysWithRounds month={anchor.getMonth()} />
              </div>
            </>
          )}
          {loading && (
            <div className="absolute inset-0 z-10 flex items-start justify-center rounded-xl bg-white/70 pt-24 backdrop-blur-[1px] dark:bg-zinc-950/70">
              <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-900" role="status">
                <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />
                Loading {callers ? 'caller rounds' : 'interviews'}…
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
