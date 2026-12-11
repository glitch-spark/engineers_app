import type { MouseEvent } from 'react';
import useSWR from 'swr';
import { MessageSquareText, PhoneCall } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { InterviewRoundRow } from '../../api/endpoints';
import NameWithAvatar from '../../components/NameWithAvatar';
import Button from '../../components/Button';
import Spinner from '../../components/Spinner';
import { EmptyState, ErrorState, TableStateRow } from '../../components/states';
import type { Interview } from '../../components/interview/types';
import { CALLER_METHOD_OPTIONS } from '../../components/interview/types';
import { callerRoundsQuery, summaryQuery, type InterviewFilters } from '../../lib/interviewFilters';
import {
  interviewStatusBadgeClass, interviewStatusLabel, normalizeInterviewStatus, stageBadgeClass, stageLabel, statusWhy,
} from '../../lib/stageBadge';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { formatInZone, zoneAbbrev } from '../../lib/interviewTimezone';
import Pagination from '../../components/Pagination';
import { useCallers } from '../../lib/useCallers';
import { CALLER_DOT, UNASSIGNED_CHIP, callerLabel, isUnassigned } from '../../lib/callerColors';
import RoundTrail from './RoundTrail';
import InterviewTotals from './InterviewTotals';
import { ResumeScoreCell } from '../../components/interview/LinkedResumeCard';

const COLS = 9;

/** Caller interviews tab, List: every user's caller rounds, one row per round; click a row to open its interview in the side pane,
 * scrolled to that round, where admins and interview managers assign the caller. */
export default function CallerRoundsList({
  filters,
  update,
  filtersActive = false,
  onClearFilters,
  onOpenRound,
}: {
  filters: InterviewFilters;
  update: (patch: Partial<InterviewFilters>) => void;
  /** The bar differs from its defaults (the empty state then offers Clear filters). */
  filtersActive?: boolean;
  onClearFilters?: () => void;
  onOpenRound: (iv: Interview, roundId: string) => void;
}) {
  const { tz } = useInterviewTimezone();
  const { byId } = useCallers();
  const query = callerRoundsQuery(filters, filters.size, new Date(), tz);
  // No query while the Custom range is invalid (the bar says why): nothing to load, so no endless spinner.
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    query ? ['caller-rounds-list', JSON.stringify(query)] : null,
    () => api.listCallerRounds(query!),
    { keepPreviousData: true },
  );
  // SWR keeps the last page of rows when the key goes null; an invalid range shows none.
  const rows = (query ? data?.rounds : undefined) ?? [];
  const pagination = query ? data?.pagination : undefined;
  // Also a new filter loading over a previous empty answer: say loading, not "no results".
  const firstLoad = !!query && isLoading && (!data || rows.length === 0);
  // A failed request shows the error, never "No caller rounds match" (that reads as real data).
  const failed = !!query && !!error && !isLoading;
  // A period or filter not fetched yet: the previous rows stay, dimmed, under a loading note.
  const refetching = !!data && (isLoading || isValidating) && !failed;
  const empty = !firstLoad && !failed && rows.length === 0;

  const ivOf = (row: InterviewRoundRow) => data?.interviews?.[row.interviewId] as unknown as Interview | undefined;
  const open = (row: InterviewRoundRow) => {
    const iv = ivOf(row);
    if (iv) onOpenRound(iv, row.roundId);
  };
  const when = (row: InterviewRoundRow) => formatInZone(new Date(row.scheduledAt), tz,
    { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const methodOf = (row: InterviewRoundRow) => {
    const iv = ivOf(row);
    // Someone else's interview: how the caller joins isn't sent.
    if (iv?.summaryOnly) return { label: '—', value: '' };
    const caller = iv?.stageHistory?.find((e) => e.id === row.roundId)?.caller;
    return {
      label: CALLER_METHOD_OPTIONS.find((o) => o.value === caller?.method)?.label ?? 'TBD',
      value: caller?.methodValue || '',
    };
  };

  const callerCell = (row: InterviewRoundRow, wrap = false) => {
    const known = row.callerId ? byId.get(row.callerId) : undefined;
    const none = isUnassigned(row);
    return (
      <span className={`inline-flex min-w-0 items-center gap-1.5 ${wrap ? '' : 'whitespace-nowrap'}`}>
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${none ? `border ${UNASSIGNED_CHIP}` : known ? CALLER_DOT[known.color] : 'bg-zinc-400'}`} aria-hidden />
        <span className={`${wrap ? 'break-words' : ''} ${none ? 'text-muted' : 'font-medium'}`}>{callerLabel(row)}</span>
      </span>
    );
  };
  // Every round of the row's interview, as on the Interviews list.
  const roundsCell = (row: InterviewRoundRow) => <RoundTrail rounds={ivOf(row)?.stageHistory ?? []} tz={tz} />;
  const scoreCell = (row: InterviewRoundRow) => {
    const iv = ivOf(row);
    return iv?.summaryOnly ? <span className="text-faint">—</span> : <ResumeScoreCell link={iv?.resumeLink} />;
  };
  const stageCell = (row: InterviewRoundRow) => (
    <span className={`badge whitespace-nowrap ${stageBadgeClass(row.stage)}`}>{stageLabel(row.stage)}</span>
  );
  const statusCell = (row: InterviewRoundRow) => {
    const s = normalizeInterviewStatus(row.status);
    const why = statusWhy(s, row.statusReason, row.statusNote);
    const note = why && `${why.label}: ${why.text}`;
    return (
      <span className={`badge whitespace-nowrap ${interviewStatusBadgeClass(s)}`} title={note || undefined}>
        {interviewStatusLabel(s)}
        {note && <><MessageSquareText size={11} className="ml-1 inline" aria-hidden /><span className="sr-only">. {note}</span></>}
      </span>
    );
  };
  const sortWhen = () => update({ dir: filters.dir === 'desc' ? 'asc' : 'desc', page: 1 });
  /** The company name is the row's real control; a click elsewhere on the row is a mouse shortcut to the same. */
  const openButton = (row: InterviewRoundRow, className: string) => (
    <button type="button" className={`text-left font-medium text-strong hover:underline ${className}`}
      onClick={(e: MouseEvent) => { e.stopPropagation(); open(row); }}>
      {row.companyName || 'Untitled company'}
    </button>
  );

  return (
    <div className="space-y-3">
      <InterviewTotals query={summaryQuery(query, { callers: true })} status={filters.status} onStatus={(status) => update({ status })} />
      {failed ? (
        <ErrorState title="Couldn't load caller rounds" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : empty ? (
        <EmptyState
          icon={<PhoneCall size={28} />}
          title={!query ? 'Pick a valid date range' : filtersActive ? 'No caller rounds match these filters' : 'No caller rounds this week'}
          description={!query
            ? 'The Custom dates in the filter bar are not a valid range.'
            : filtersActive ? 'Try another date range, or clear the filters.' : 'Rounds with "Request a caller" on show up here.'}
          action={query && filtersActive && onClearFilters
            ? <Button variant="outline" size="sm" onClick={onClearFilters}>Clear filters</Button>
            : undefined}
        />
      ) : (
        <div className="refresh-region relative" aria-busy={firstLoad || refetching || undefined}>
          {refetching && (
            <div role="status" className="pointer-events-none absolute left-1/2 top-2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <Spinner size="xs" className="text-sky-600 dark:text-sky-400" /> Loading caller rounds…
            </div>
          )}
          <div className="table-wrap hidden sm:block">
            <table className="min-w-full text-sm">
              <caption className="sr-only">Caller rounds</caption>
              <thead className="table-head">
                <tr>
                  <th scope="col" aria-sort={filters.dir === 'asc' ? 'ascending' : 'descending'} className="px-3 py-2.5 text-left">
                    <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap font-medium uppercase hover:text-strong" onClick={sortWhen}>
                      When ({zoneAbbrev(new Date(), tz)})
                      <span aria-hidden className="text-micro text-muted">{filters.dir === 'asc' ? '▲' : '▼'}</span>
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left">Company</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Stage</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Status</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Score</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Rounds</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Caller</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Method</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Owner</th>
                </tr>
              </thead>
              <tbody>
                <TableStateRow colSpan={COLS} loading={firstLoad} skeletonRows={5} />
                {rows.map((row) => {
                  const method = methodOf(row);
                  return (
                    <tr key={`${row.interviewId}:${row.roundId}`} className="table-row cursor-pointer" onClick={() => open(row)}>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{when(row)}</td>
                      <td className="min-w-[10rem] max-w-[16rem] px-3 py-2.5">
                        {openButton(row, 'line-clamp-2 break-words')}
                        {row.profileLabel && <div className="truncate text-xs text-muted" title={row.profileLabel}>{row.profileLabel}</div>}
                      </td>
                      <td className="px-3 py-2.5">{stageCell(row)}</td>
                      <td className="px-3 py-2.5">{statusCell(row)}</td>
                      <td className="px-3 py-2.5">{scoreCell(row)}</td>
                      <td className="px-3 py-2.5">{roundsCell(row)}</td>
                      <td className="px-3 py-2.5">{callerCell(row)}</td>
                      <td className="max-w-[10rem] px-3 py-2.5">
                        <div className="whitespace-nowrap">{method.label}</div>
                        {method.value && <div className="truncate text-xs text-muted" title={method.value}>{method.value}</div>}
                      </td>
                      <td className="max-w-[12rem] px-3 py-2.5">
                        <span className="block" title={row.ownerName || undefined}><NameWithAvatar name={row.ownerName} size="sm" className="max-w-full" /></span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 sm:hidden" aria-label="Caller rounds">
            {firstLoad && Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="panel space-y-2 p-3" aria-hidden="true">
                <div className="skeleton h-4 w-1/2 animate-pulse" />
                <div className="skeleton h-3 w-3/4 animate-pulse" />
                <div className="skeleton h-6 w-2/3 animate-pulse" />
              </li>
            ))}
            {rows.map((row) => (
              <li key={`${row.interviewId}:${row.roundId}`}>
                <div onClick={() => open(row)} className="panel block w-full cursor-pointer space-y-2 p-3 text-left">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {openButton(row, 'block max-w-full truncate')}
                      <div className="truncate text-xs text-muted tabular-nums">{when(row)} · {row.ownerName || '—'}</div>
                    </div>
                    <span className="min-w-0 max-w-[45%] shrink-0">{callerCell(row, true)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">{stageCell(row)}{statusCell(row)}
                    {ivOf(row)?.resumeLink?.score && scoreCell(row)}
                    {roundsCell(row)}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!failed && (
        <Pagination
          info={pagination}
          onPage={(page) => update({ page })}
          pageSize={filters.size}
          onPageSize={(size) => update({ size })}
          label="Caller rounds pages"
          loading={isValidating}
        />
      )}
    </div>
  );
}
