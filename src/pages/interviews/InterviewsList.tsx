import type { MouseEvent } from 'react';
import useSWR from 'swr';
import { CalendarClock, PhoneCall, Plus } from 'lucide-react';
import { NoCallerBadge, isUpcomingScheduled } from '../../components/interview/NoCallerBadge';
import * as api from '../../api/endpoints';
import { canUpdateRound, isTbdRound } from '../../lib/canConfirm';
import { useAuth } from '../../auth/useAuth';
import NameWithAvatar from '../../components/NameWithAvatar';
import ActionMenu from '../../components/ActionMenu';
import Button from '../../components/Button';
import Spinner from '../../components/Spinner';
import { EmptyState, ErrorState, TableStateRow } from '../../components/states';
import type { Interview } from '../../components/interview/types';
import type { PanelMode } from '../../components/interview/InterviewPanel';
import InstantSaveSelect from '../../components/interview/InstantSaveSelect';
import { formatProfileLabel } from '../../lib/countries';
import { listQuery, summaryQuery, type InterviewFilters, type ListSort } from '../../lib/interviewFilters';
import Pagination from '../../components/Pagination';
import { notify } from '../../lib/notify';
import {
  INTERVIEW_STATUSES,
  interviewStatusBadgeClass,
  interviewStatusLabel,
  interviewStatusTint,
  normalizeInterviewStatus,
  stageBadgeClass,
  stageLabel,
  statusNotePrompt,
} from '../../lib/stageBadge';
import { useStatusNotePrompt } from '../../components/interview/StatusNoteDialog';
import RoundTrail from './RoundTrail';
import InterviewTotals from './InterviewTotals';
import { ResumeScoreCell } from '../../components/interview/LinkedResumeCard';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { formatInZone, zoneAbbrev } from '../../lib/interviewTimezone';

export type OpenPanel = (iv: Interview, mode?: PanelMode, roundId?: string) => void;

const COLS = 10;

function whenText(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return formatInZone(d, tz, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function profileText(iv: Interview): string {
  const a = typeof iv.accountId === 'object' ? iv.accountId : null;
  return formatProfileLabel(a?.name || a?.email, a?.country, '—', a?.region);
}

/** Clicks on a row's own controls don't also open the row. */
const stop = (e: MouseEvent) => e.stopPropagation();

/** Server-paginated table, one row per interview (the latest round sets stage/status). */
export default function InterviewsList({
  filters,
  update,
  filtersActive = false,
  onClearFilters,
  onNew,
  onSaved,
  onOpen,
  onDelete,
}: {
  filters: InterviewFilters;
  update: (patch: Partial<InterviewFilters>) => void;
  /** The bar differs from its defaults (the empty state then offers Clear filters). */
  filtersActive?: boolean;
  onClearFilters?: () => void;
  onNew?: () => void;
  /** A status was saved here: refresh what depends on it (the list, the totals, Needs your input). */
  onSaved?: () => unknown;
  onOpen: OpenPanel;
  onDelete: (iv: Interview) => void;
}) {
  const { user } = useAuth();
  const { tz } = useInterviewTimezone();
  const query = listQuery(filters, filters.size, new Date(), tz);
  // No query while the Custom range is invalid (the bar says why): nothing to load, so no endless spinner.
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    query ? ['interviews-list', JSON.stringify(query)] : null,
    () => api.listInterviews(query!),
    { keepPreviousData: true },
  );
  // SWR keeps the last page of rows when the key goes null; an invalid range shows none.
  const rows = (query ? (data?.interviews as Interview[] | undefined) : undefined) ?? [];
  const pagination = query ? data?.pagination : undefined;
  // Also a new filter loading over a previous empty answer: say loading, not "no results".
  const firstLoad = !!query && isLoading && (!data || rows.length === 0);
  // A failed request shows the error, never the empty state (that would read as "your interviews are gone").
  const failed = !!query && !!error && !isLoading;
  // Another page, sort or filter is on its way: the old rows stay, dimmed, and the pager keeps its place.
  const refetching = !!data && (isLoading || isValidating) && !failed;
  const empty = !firstLoad && !failed && rows.length === 0;

  const canEdit = (iv: Interview) => {
    const owner = typeof iv.createdBy === 'object' ? iv.createdBy._id : iv.createdBy;
    return user?.role === 'admin' || owner === user?.id;
  };

  const { prompt: askStatusNote, dialog: statusNoteDialog } = useStatusNotePrompt();

  /** The row's Status select (it shows the pick, busy, until this settles). Resolves false when the user backed out
   *  of the reason / feedback question; throws when the save failed. */
  const setTipStatus = async (iv: Interview, status: string): Promise<boolean> => {
    const tip = iv.stageHistory?.[iv.stageHistory.length - 1];
    if (!tip) return false;
    const save = async (extra: api.InterviewStageInput) => {
      await api.updateInterviewStage(iv._id, tip.id, { status, ...extra });
      notify.success('Status updated');
      // The list, the totals and "Needs your input" (a round answered here leaves it).
      void (onSaved ? onSaved() : mutate());
    };
    if (statusNotePrompt(status)) {
      const same = tip.status === status;
      // The dialog saves, and stays open with the typed reason if that fails.
      const answer = await askStatusNote(
        status, `${iv.companyName || 'Interview'} · ${stageLabel(tip.stage)}`, same ? tip.statusNote : '', same ? tip.statusReason : '',
        (a) => save({ statusNote: a.note, ...(a.reason ? { statusReason: a.reason } : {}) }),
      );
      return !!answer;
    }
    try {
      await save({});
      return true;
    } catch (err) {
      notify.error(err, 'Failed to update status');
      throw err;
    }
  };

  const sortHeader = (key: ListSort, label: string) => {
    const active = filters.sort === key;
    const ariaSort = active ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return (
      <th scope="col" aria-sort={ariaSort} className="px-3 py-2.5 text-left">
        <button
          type="button"
          className="inline-flex items-center gap-1 font-medium uppercase hover:text-strong"
          onClick={() => update({ sort: key, dir: active && filters.dir === 'desc' ? 'asc' : 'desc' })}
        >
          {label}
          <span aria-hidden className="text-micro text-muted">{active ? (filters.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
        </button>
      </th>
    );
  };

  const rowMenu = (iv: Interview) => {
    if (!canEdit(iv)) return null;
    const tip = iv.stageHistory?.[iv.stageHistory.length - 1];
    return (
      <span onClick={stop}>
        <ActionMenu
          label={`Actions for ${iv.companyName || 'interview'}`}
          items={[
            { label: 'Add next round', onSelect: () => onOpen(iv, 'addRound') },
            { label: 'Edit', onSelect: () => onOpen(iv, tip ? 'editRound' : 'editDetails', tip?.id) },
            { label: 'Delete', danger: true, onSelect: () => onDelete(iv) },
          ]}
        />
      </span>
    );
  };

  const statusCell = (iv: Interview) => {
    const status = normalizeInterviewStatus(iv.status);
    if (!canUpdateRound(user, iv) || !iv.stageHistory?.length) {
      return <span className={`badge ${interviewStatusBadgeClass(status)}`}>{interviewStatusLabel(status)}</span>;
    }
    return (
      <span onClick={stop}>
        <InstantSaveSelect
          label={`Status of ${iv.companyName || 'interview'}`}
          value={status}
          options={[...INTERVIEW_STATUSES]}
          onSave={(next) => setTipStatus(iv, next)}
          className="h-8 py-0 pl-2.5 text-xs"
          classNameFor={interviewStatusTint}
        />
      </span>
    );
  };

  const stageCell = (iv: Interview) => (
    iv.stage ? <span className={`badge whitespace-nowrap ${stageBadgeClass(iv.stage)}`}>{stageLabel(iv.stage)}</span> : <span className="text-muted">—</span>
  );

  /** Who takes the latest round: Self (the owner), or Caller with the caller's name ("TBD" when unassigned). */
  const callerCell = (iv: Interview) => {
    if (!iv.caller?.enabled) return <span className="badge badge-neutral">Self</span>;
    const name = (iv.caller.callerName || '').trim();
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="badge badge-info inline-flex items-center gap-1 whitespace-nowrap">
          <PhoneCall size={12} className="shrink-0" aria-hidden />
          Caller
        </span>
        <span className={`break-words ${!name || name === 'TBD' ? 'text-muted' : ''}`}>{name && name !== 'TBD' ? name : 'TBD'}</span>
        {isUpcomingScheduled(iv.status, iv.scheduledAt) && isTbdRound({ caller: iv.caller }) && <NoCallerBadge />}
      </span>
    );
  };

  /** The company name is the row's real control (keyboard and screen readers); a click anywhere else on the row is
   *  a mouse shortcut to the same. */
  const openButton = (iv: Interview, className: string) => (
    <button type="button" className={`text-left font-medium text-strong hover:underline ${className}`}
      onClick={(e) => { e.stopPropagation(); onOpen(iv); }}>
      {iv.companyName || 'Untitled company'}
    </button>
  );

  const emptyState = (
    <EmptyState
      icon={<CalendarClock size={28} />}
      title={!query ? 'Pick a valid date range' : filtersActive ? 'No interviews match these filters' : 'No interviews this week'}
      description={!query
        ? 'The Custom dates in the filter bar are not a valid range.'
        : filtersActive ? 'Try another date range, or clear the filters.' : 'Rounds you add show up here, newest first.'}
      action={query && filtersActive && onClearFilters ? (
        <Button variant="outline" size="sm" onClick={onClearFilters}>Clear filters</Button>
      ) : query && onNew ? (
        <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={onNew}>New interview</Button>
      ) : undefined}
    />
  );

  return (
    <div className="space-y-3">
      {statusNoteDialog}
      <InterviewTotals query={summaryQuery(query)} status={filters.status} onStatus={(status) => update({ status })} />
      {failed ? (
        <ErrorState title="Couldn't load interviews" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : empty ? (
        emptyState
      ) : (
        <div className="refresh-region relative" aria-busy={firstLoad || refetching || undefined}>
          {refetching && (
            <div role="status" className="pointer-events-none absolute left-1/2 top-2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <Spinner size="xs" className="text-sky-600 dark:text-sky-400" /> Loading interviews…
            </div>
          )}
          <div className="table-wrap hidden sm:block">
            <table className="min-w-full text-sm">
              <caption className="sr-only">Interviews</caption>
              <thead className="table-head">
                <tr>
                  {sortHeader('company', 'Company')}
                  <th scope="col" className="px-3 py-2.5 text-left">Profile</th>
                  {sortHeader('stage', 'Stage')}
                  <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-left">Self / caller</th>
                  {sortHeader('latest', `Latest round (${zoneAbbrev(new Date(), tz)})`)}
                  {sortHeader('status', 'Status')}
                  <th scope="col" className="px-3 py-2.5 text-left">Score</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Rounds</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Owner</th>
                  <th scope="col" className="w-10 px-3 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <TableStateRow colSpan={COLS} loading={firstLoad} skeletonRows={5} />
                {rows.map((iv) => (
                  <tr key={iv._id} className="table-row cursor-pointer" onClick={() => onOpen(iv)}>
                    <td className="px-3 py-2.5">
                      {openButton(iv, 'break-words')}
                      {iv.appliedPosition && <div className="break-words text-xs text-muted">{iv.appliedPosition}</div>}
                    </td>
                    <td className="px-3 py-2.5">{profileText(iv)}</td>
                    <td className="px-3 py-2.5">{stageCell(iv)}</td>
                    <td className="px-3 py-2.5">{callerCell(iv)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{whenText(iv.scheduledAt, tz)}</td>
                    <td className="px-3 py-2.5">{statusCell(iv)}</td>
                    <td className="px-3 py-2.5">{iv.summaryOnly ? <span className="text-faint">—</span> : <ResumeScoreCell link={iv.resumeLink} />}</td>
                    <td className="px-3 py-2.5"><RoundTrail rounds={iv.stageHistory ?? []} tz={tz} /></td>
                    <td className="px-3 py-2.5"><NameWithAvatar name={iv.ownerName || iv.ownerEmail} size="sm" /></td>
                    <td className="px-3 py-2.5 text-right">{rowMenu(iv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 sm:hidden" aria-label="Interviews">
            {firstLoad && Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="panel space-y-2 p-3" aria-hidden="true">
                <div className="skeleton h-4 w-1/2 animate-pulse" />
                <div className="skeleton h-3 w-3/4 animate-pulse" />
                <div className="skeleton h-6 w-2/3 animate-pulse" />
              </li>
            ))}
            {rows.map((iv) => (
              <li key={iv._id}>
                {/* Not role="button": it holds the status select and the ⋯ menu, which must stay their own controls. */}
                <div onClick={() => onOpen(iv)} className="panel block w-full cursor-pointer space-y-2 p-3 text-left">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {openButton(iv, 'block max-w-full truncate')}
                      <div className="truncate text-xs text-muted">{profileText(iv)}{iv.appliedPosition ? ` · ${iv.appliedPosition}` : ''}</div>
                    </div>
                    {rowMenu(iv)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {stageCell(iv)}
                    {callerCell(iv)}
                    <span className="tabular-nums text-muted">{whenText(iv.scheduledAt, tz)}</span>
                    {statusCell(iv)}
                    {iv.resumeLink?.score && <ResumeScoreCell link={iv.resumeLink} />}
                    <RoundTrail rounds={iv.stageHistory ?? []} tz={tz} />
                  </div>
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
          label="Interviews pages"
          loading={isValidating}
        />
      )}
    </div>
  );
}
