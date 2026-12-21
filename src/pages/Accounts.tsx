import useSWR from 'swr';
import { useState, useEffect, useMemo, useRef, useId } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { notify } from '../lib/notify';
import { formatDate } from '../lib/dates';
import { useProfileArchive } from '../lib/useProfileArchive';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import { EmptyState, InlineError, TableStateRow } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import PageHeader from '../components/PageHeader';
import Segmented from '../components/Segmented';
import ProfileRow, { type Compared, type ProfileListItem } from '../components/profiles/ProfileRow';
import { PROFILE_STATUS_OPTIONS } from '../lib/profileArchive';
import {
  PROFILE_ALL_USERS, PROFILE_CLEAR_KEYS, PROFILE_PRESETS, PROFILE_REGION_OPTIONS, PROFILE_URL_DEFAULTS, dropLegacyRange, legacyRangePatch,
  parseProfileValues, readLegacyRange, profileBenchmarkParams, profileCanClear, profileDays, profileListParams, profileMetricsParams,
  profileRangeError, type ProfileKey,
} from '../lib/profileFilters';
import { STEP_ORDER, needsWork, nextStep } from '../lib/profileNextStep';
import { isoDay } from '../lib/dateRange';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useFirstTeamMember } from '../lib/useFirstTeamMember';
import DateRangeFilter, { type DateRangeValue } from '../components/filters/DateRangeFilter';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import SearchFilter from '../components/filters/SearchFilter';
import Select from '../components/Select';
import { keptAlerts, sinceDay, windowsMatch } from '../lib/profileList';

type SortKey = 'bids' | 'interviews' | 'rate' | 'score';

const SORT_COLUMNS: [SortKey, string][] = [
  ['bids', 'Bids'],
  ['interviews', 'Interviews'],
  ['rate', 'Interview rate'],
  ['score', 'Resume score'],
];

const COLUMNS = SORT_COLUMNS.length + 3;

const sortValue = (m: api.ProfileMetricsRow | undefined, key: SortKey): number | null => {
  if (!m || m.spanWeeks === 0) return null;
  switch (key) {
    case 'bids': return m.bids;
    case 'interviews': return m.interviews;
    case 'rate': return m.interviewsPerBid;
    case 'score': return m.tailorScore?.avg ?? m.matchScore?.avg ?? null;
  }
};

/** After a control is disabled mid-save the browser drops its focus to the page; put it back once it works again. */
function refocus(el: HTMLElement | null) {
  if (el?.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus();
}

/** One list of profiles, with what the page needs to tell loading, failed, stale and current rows apart. */
function useProfileList(params: ReturnType<typeof profileListParams>, enabled: boolean) {
  const key = JSON.stringify(params);
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    enabled ? (['accounts', key] as const) : null,
    async () => ({ ...(await api.listAccounts(params)), forKey: key }),
    { keepPreviousData: true },
  );
  const rows = useMemo(() => (data?.accounts as ProfileListItem[] | undefined) ?? [], [data]);
  return {
    rows,
    count: data ? rows.length : undefined,
    error: error as unknown,
    /** The rows answer the current filters (a failed background refresh keeps them; a failed filter change doesn't). */
    current: data?.forKey === key,
    firstLoad: !data && !error,
    refreshing: !!data && isLoading,
    validating: isValidating,
    mutate,
  };
}

export default function AccountsPage() {
  const filterId = useId();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [confirm, confirmDialog] = useConfirmDialog();

  // Filters live in the URL (defaults left out), so a reload or a shared link keeps them.
  // Admins open on the first team member (A–Z); All users and any other pick are written to the URL and win.
  const [urlValues, patchUrl] = useUrlFilters(PROFILE_URL_DEFAULTS);
  const firstMember = useFirstTeamMember(isAdmin);
  const defaultUser = isAdmin ? firstMember.id ?? '' : '';
  // Nothing is asked for while the default is unknown, so another user's profiles never flash first.
  const userPending = isAdmin && !urlValues.user && firstMember.loading;
  const filters = parseProfileValues(urlValues, defaultUser);
  const view = filters.status;
  /** The picked owner, or '' for every owner. */
  const userId = filters.user === PROFILE_ALL_USERS ? '' : filters.user;
  const [searchParams] = useSearchParams();
  const urlHasRange = searchParams.has('range');
  // Local calendar day, as the page has always worked out its periods.
  const today = isoDay(new Date());
  const allTime = filters.range === 'all_time';
  const rangeError = profileRangeError(filters);
  const rangeDates = profileDays(filters, today);
  const rangeValue: DateRangeValue = { preset: filters.range, from: filters.from, to: filters.to };
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);

  // The range this page used to keep in localStorage moves to the URL once (when the URL has none), then the old key
  // is dropped. Nothing is requested until that is done, so the list doesn't load All time first.
  const [legacyDone, setLegacyDone] = useState(() => readLegacyRange() === null);
  const liveRef = useRef({ urlHasRange, patchUrl });
  liveRef.current = { urlHasRange, patchUrl };
  useEffect(() => {
    const stored = readLegacyRange();
    if (stored !== null) {
      const patch = legacyRangePatch(liveRef.current.urlHasRange, stored);
      if (patch) liveRef.current.patchUrl(patch);
      dropLegacyRange();
    }
    setLegacyDone(true);
  }, []);

  // The active profiles are always loaded (the Active and Needs work counts), the archived ones only in their view.
  // A filter change keeps the rows on screen (dimmed, busy) until the next ones arrive. Each answer carries the request
  // it answers, so the page can tell the current rows from the previous filter's.
  const activeList = useProfileList(profileListParams({ ...filters, status: 'active' }, isAdmin), legacyDone && !userPending);
  const archivedList = useProfileList(
    profileListParams({ ...filters, status: 'archived' }, isAdmin), legacyDone && !userPending && view === 'archived');
  const list = view === 'archived' ? archivedList : activeList;

  // Metrics load on their own key so the list never waits on them.
  // A partial or invalid Custom range asks for nothing (the bar says why).
  const metricsParams = profileMetricsParams(filters, today, isAdmin);
  const {
    data: metricsData, error: metricsError, isLoading: metricsLoading, isValidating: metricsValidating, mutate: mutateMetrics,
  } = useSWR(
    !metricsParams || !legacyDone || userPending
      ? null
      : (['account-metrics', rangeDates?.from ?? 'all', rangeDates?.to ?? '', isAdmin ? userId : ''] as const),
    () => api.getProfileMetrics(metricsParams ?? {}),
    { revalidateOnFocus: false }
  );
  const metricsById = useMemo(
    () => new Map((metricsData?.rows ?? []).map((r) => [r.accountId, r])),
    [metricsData]
  );
  // Next steps don't depend on the date range: the last ones stay while the same owner's next range loads (or fails).
  const lastAlerts = useRef<ReturnType<typeof keptAlerts>>(null);
  lastAlerts.current = keptAlerts(lastAlerts.current, isAdmin ? userId : '',
    metricsData ? metricsData.alerts ?? null : undefined);
  const alerts = lastAlerts.current?.alerts ?? null;
  const alertsLoading = !lastAlerts.current && !metricsError && !rangeError;

  // "All profiles" over the same days (cached on the server for 15 minutes); a failure only hides the comparison.
  const benchParams = profileBenchmarkParams(filters, today);
  const { data: bench } = useSWR(
    !benchParams || !legacyDone
      ? null
      : (['metrics-benchmark', rangeDates?.from ?? 'all', rangeDates?.to ?? ''] as const),
    () => api.getMetricsBenchmark(benchParams ?? { period: 'all' }),
    { revalidateOnFocus: false }
  );
  // When the compared window starts after the range (All time), the average says since when it counts.
  const compared: Compared | null = metricsData && bench && windowsMatch(metricsData, bench)
    ? { all: bench, from: metricsData.comparedFrom ?? '', since: sinceDay(rangeDates?.from ?? null, metricsData.comparedFrom) }
    : null;

  // The lookup lists every user; /users is paginated (10 by default), which cut the filter short.
  const { data: usersData } = useSWR(isAdmin ? ['users-lookup'] : null, () => api.lookupUsers());
  const users = usersData?.users ?? [];

  const clearFilters = () =>
    patchUrl(Object.fromEntries(PROFILE_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<ProfileKey, string>>);

  const { archive, unarchive, busyId } = useProfileArchive();
  const regionRef = useRef<HTMLDivElement>(null);
  // The row leaves the view with the button that had the focus: hand it to the list.
  const andRefocus = (saved: Promise<boolean>) => void saved.then((ok) => ok && setTimeout(() => refocus(regionRef.current), 0));

  const remove = async (acc: ProfileListItem) => {
    const done = await confirm({
      title: 'Delete profile?',
      body: (
        <>
          <p>"{acc.name}" will be permanently deleted. This can't be undone.</p>
          {!acc.archived && <p className="mt-2 text-muted">To hide it but keep its history, archive it instead.</p>}
        </>
      ),
      confirmLabel: 'Delete profile',
      tone: 'danger',
      action: () => api.deleteAccount(acc._id),
    });
    if (!done) return;
    notify.success(`Profile "${acc.name}" deleted`);
    void list.mutate();
    void mutateMetrics();
  };

  // The creator or an admin can archive or delete a profile (the API returns 404 for anyone else).
  const rowActions = (a: ProfileListItem) => {
    const ownerId = typeof a.createdBy === 'object' ? a.createdBy?._id : a.createdBy;
    if (!isAdmin && (!user?.id || ownerId !== user.id)) return [];
    return [
      a.archived
        ? { label: 'Unarchive', busy: busyId === a._id, onSelect: () => andRefocus(unarchive(a)) }
        : { label: 'Archive', busy: busyId === a._id, onSelect: () => andRefocus(archive(a)) },
      { label: 'Delete', danger: true, onSelect: () => void remove(a) },
    ];
  };

  // Generate saves on change: the new value shows at once, the box is disabled with a spinner while it saves (one
  // request per row at a time), and the old value comes back if the save fails.
  const [generatePending, setGeneratePending] = useState<Record<string, boolean>>({});
  const generateSaving = useRef(new Set<string>());
  const toggleShowInGenerate = async (acc: ProfileListItem, box: HTMLInputElement) => {
    if (generateSaving.current.has(acc._id)) return;
    generateSaving.current.add(acc._id);
    const next = acc.showInGenerate === false;
    setGeneratePending((p) => ({ ...p, [acc._id]: next }));
    try {
      await api.updateAccount(acc._id, { showInGenerate: next });
      await list.mutate();
      notify.success(next ? `"${acc.name}" will appear in Generate` : `"${acc.name}" hidden from Generate`);
    } catch (err) {
      notify.error(err, "Couldn't update the profile");
    } finally {
      generateSaving.current.delete(acc._id);
      setGeneratePending(({ [acc._id]: _done, ...rest }) => rest);
      requestAnimationFrame(() => refocus(box));
    }
  };

  const selfSince = metricsData?.selfBidsSince;
  const selfSinceNote = `Self bids are counted from ${
    selfSince ? formatDate(selfSince.slice(0, 10)) : 'the day they started being typed per profile'
  }`;

  // First click sorts descending, the next ascending; rows without a value always go last.
  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }));

  const activeRows = activeList.rows;
  const steps = useMemo(
    () => new Map(activeRows.map((a) => [a._id, nextStep(a, alerts, today)])),
    [activeRows, alerts, today],
  );
  const workCount = alerts ? activeRows.filter((a) => needsWork(steps.get(a._id) ?? null)).length : undefined;

  const listRows = list.rows;
  const rows = useMemo(() => {
    const shown = view === 'work' ? listRows.filter((a) => needsWork(steps.get(a._id) ?? null)) : listRows;
    if (view === 'archived') return shown; // no numbers and no next steps: the server's order
    const metric = (a: ProfileListItem, key: SortKey) => sortValue(metricsById.get(a._id), key);
    if (!sort) {
      const rank = (a: ProfileListItem) => STEP_ORDER[steps.get(a._id)?.kind ?? 'ok'];
      return shown.toSorted((a, b) => rank(a) - rank(b) || (metric(b, 'interviews') ?? 0) - (metric(a, 'interviews') ?? 0));
    }
    return shown.toSorted((a, b) => {
      const x = metric(a, sort.key);
      const y = metric(b, sort.key);
      if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
      return sort.dir === 'desc' ? y - x : x - y;
    });
  }, [view, listRows, steps, sort, metricsById]);
  // Previous / Next on a profile's page walk through these.
  const queue = rows.filter((a) => needsWork(steps.get(a._id) ?? null)).map((a) => a._id);
  const sorted = view === 'archived' ? null : sort;
  const sortWords = sorted
    ? `Sorted by ${SORT_COLUMNS.find(([k]) => k === sorted.key)![1].toLowerCase()}, ${sorted.dir === 'desc' ? 'highest' : 'lowest'} first.`
    : '';
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const toggleOpen = (id: string) => setOpenIds((ids) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  // What an empty list means here: filters that match nothing, nothing to do, one owner without profiles, or none at all.
  const ownerName = isAdmin && userId ? users.find((u) => u._id === userId)?.name || 'This user' : null;
  const emptyState = (() => {
    if (view === 'work' && listRows.length > 0) {
      return (
        <EmptyState
          compact
          title="Nothing needs work"
          description="Every active profile here is getting interviews, or is waiting for results."
          action={<Button variant="outline" size="sm" onClick={() => patchUrl({ status: 'active' })}>Show all active</Button>}
        />
      );
    }
    if (filters.q || filters.region) {
      return (
        <EmptyState
          compact
          title={filters.q ? `No profiles match "${filters.q}"` : 'No profiles match these filters'}
          description={filters.q ? 'Check the spelling, or clear the filters.' : undefined}
          action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
        />
      );
    }
    if (view === 'archived') {
      return <EmptyState compact title={ownerName ? `${ownerName} has no archived profiles` : 'No archived profiles'} description="Archived profiles show up here, with their history kept." />;
    }
    if (ownerName) {
      return (
        <EmptyState
          compact
          title={`${ownerName} has no profiles yet`}
          action={<Button variant="outline" size="sm" onClick={() => patchUrl({ user: PROFILE_ALL_USERS })}>Show all users</Button>}
        />
      );
    }
    return (
      <EmptyState
        compact
        title="No profiles yet"
        description="A profile holds the resumes and prompts used to tailor applications for one kind of role."
        action={<Link to="/accounts/new" className="btn btn-sm"><Plus className="h-3.5 w-3.5" aria-hidden />New profile</Link>}
      />
    );
  })();
  // Needs work can't be told without the alerts: wait for them, or say they are missing. Never "nothing needs work".
  const workUnknown = view === 'work' && !alerts && listRows.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profiles"
        action={<>
          <Link to="/accounts/shared-prompts" className="btn-outline">Shared prompts</Link>
          <Link to="/accounts/new" className="btn"><Plus className="h-4 w-4" aria-hidden />New profile</Link>
        </>}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Which profiles"
          hideLabel
          value={view}
          onChange={(status) => patchUrl({ status })}
          options={PROFILE_STATUS_OPTIONS.map((o) => ({
            ...o,
            count: o.value === 'active' ? activeList.count : o.value === 'work' ? workCount : view === 'archived' ? archivedList.count : undefined,
          }))}
        />
        <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
          <p role="status">{sortWords}</p>
          {sorted && <button type="button" className="font-medium text-sky-700 hover:underline dark:text-sky-400" onClick={() => setSort(null)}>Needs work first</button>}
        </div>
      </div>

      <FilterBar canClear={profileCanClear(filters, isAdmin, defaultUser)} onClear={clearFilters}>
        {isAdmin && (
          <FilterField label="User" htmlFor={`${filterId}-user`} width="w-52">
            <Select
              id={`${filterId}-user`}
              className="w-full text-sm"
              value={filters.user}
              onChange={(v) => patchUrl({ user: v })}
              options={[
                { value: PROFILE_ALL_USERS, label: 'All users' },
                ...users.map((u) => ({ value: u._id, label: u.name || u.email || u._id })),
              ]}
            />
          </FilterField>
        )}
        <FilterField label="Region" htmlFor={`${filterId}-region`} width="w-36">
          <Select
            id={`${filterId}-region`}
            className="w-full text-sm"
            value={filters.region}
            onChange={(v) => patchUrl({ region: v })}
            options={PROFILE_REGION_OPTIONS}
          />
        </FilterField>
        <SearchFilter value={filters.q} onChange={(q) => patchUrl({ q })} placeholder="Search profiles…" />
        <DateRangeFilter
          value={rangeValue}
          onChange={(v) => patchUrl({ range: v.preset, from: v.from, to: v.to })}
          presets={PROFILE_PRESETS}
          allowFuture={false}
          today={today}
        />
        {/* The next filter's rows are on their way (the rows below are dimmed meanwhile). */}
        <span className="flex h-[38px] w-4 items-center" aria-hidden="true">
          {list.refreshing && <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />}
        </span>
      </FilterBar>

      {metricsError && (
        <InlineError
          title="Couldn't load the numbers and next steps"
          error={metricsError}
          onRetry={() => void mutateMetrics()}
          retrying={metricsValidating}
        />
      )}
      {!!list.error && list.current && (
        <InlineError
          title="Couldn't refresh the list; these rows may be out of date"
          error={list.error}
          onRetry={() => void list.mutate()}
          retrying={list.validating}
        />
      )}
      <div
        ref={regionRef}
        className="table-wrap refresh-region"
        role="region"
        aria-label="Profiles"
        // Keyboard users can scroll the wide table (Modern Web Guidance `responsive-table`).
        tabIndex={0}
        aria-busy={list.refreshing || undefined}
      >
        {/* Below md each row is a block with its own labels, so the header row goes. */}
        <table className="w-full text-sm max-md:block">
          <thead className="table-head max-md:hidden">
            <tr>
              <th scope="col" className="px-4 py-2.5">Profile</th>
              <th scope="col" className="px-4 py-2.5">Next step</th>
              {SORT_COLUMNS.map(([key, label]) => (
                <th
                  key={key}
                  scope="col"
                  className="px-4 py-2.5 whitespace-nowrap text-right"
                  aria-sort={sorted?.key === key ? (sorted.dir === 'desc' ? 'descending' : 'ascending') : undefined}
                >
                  <button
                    type="button"
                    className="rounded uppercase tracking-wide hover:underline"
                    aria-description="Sortable"
                    onClick={() => toggleSort(key)}
                  >
                    {label}
                    {sorted?.key === key && <span aria-hidden> {sorted.dir === 'desc' ? '↓' : '↑'}</span>}
                  </button>
                </th>
              ))}
              <th scope="col" className="px-4 py-2.5 w-16"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {list.error && !list.current ? (
              <TableStateRow colSpan={COLUMNS} error={list.error} errorTitle="Couldn't load profiles" onRetry={() => void list.mutate()} retrying={list.validating} />
            ) : list.firstLoad || (workUnknown && alertsLoading) ? (
              <TableStateRow colSpan={COLUMNS} loading skeletonRows={5} />
            ) : workUnknown ? (
              <tr>
                <td colSpan={COLUMNS}>
                  <EmptyState
                    compact
                    title="Couldn't work out next steps"
                    description="Your profiles are still there under Active."
                    action={(
                      <Button variant="outline" size="sm" onClick={() => void mutateMetrics()} busy={metricsValidating} busyLabel="Trying again…">
                        Try again
                      </Button>
                    )}
                  />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS}>{emptyState}</td>
              </tr>
            ) : rows.map((a) => {
              const generatePick = generatePending[a._id];
              return (
                <ProfileRow
                  key={a._id}
                  acc={a}
                  metrics={metricsById.get(a._id)}
                  loading={metricsLoading || (alertsLoading && !metricsData)}
                  step={steps.get(a._id) ?? null}
                  compared={compared}
                  showOwner={isAdmin && !userId}
                  queue={queue}
                  open={openIds.has(a._id)}
                  onToggle={() => toggleOpen(a._id)}
                  actions={rowActions(a)}
                  busy={busyId === a._id}
                  onArchive={() => andRefocus(archive(a))}
                  onUnarchive={() => andRefocus(unarchive(a))}
                  generate={{
                    checked: generatePick ?? a.showInGenerate !== false,
                    saving: generatePick !== undefined,
                    onChange: (box) => void toggleShowInGenerate(a, box),
                  }}
                  selfNote={allTime ? selfSinceNote : undefined}
                />
              );
            })}
          </tbody>
        </table>
      </div>

      {confirmDialog}
    </div>
  );
}
