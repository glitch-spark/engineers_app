import useSWR from 'swr';
import { useState, useEffect, useMemo, useRef, useId, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Plus } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { notify } from '../lib/notify';
import { formatDate } from '../lib/dates';
import { useAsyncAction } from '../lib/useAsyncAction';
import ActionMenu from '../components/ActionMenu';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import { EmptyState, TableStateRow } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import NameWithAvatar from '../components/NameWithAvatar';
import PageHeader from '../components/PageHeader';
import { countryFlag, countryName } from '../lib/countries';
import { PROFILE_STATUS_OPTIONS } from '../lib/profileArchive';
import { fmtCount, fmtPerWeek, fmtRate, fmtScore, tailoredText } from '../lib/profileMetrics';
import {
  PROFILE_ALL_USERS, PROFILE_CLEAR_KEYS, PROFILE_PRESETS, PROFILE_REGION_OPTIONS, PROFILE_URL_DEFAULTS, dropLegacyRange, legacyRangePatch,
  parseProfileValues, readLegacyRange, profileBenchmarkParams, profileCanClear, profileDays, profileListParams, profileMetricsParams,
  profileRangeError, type ProfileKey,
} from '../lib/profileFilters';
import { isoDay } from '../lib/dateRange';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useFirstTeamMember } from '../lib/useFirstTeamMember';
import DateRangeFilter, { type DateRangeValue } from '../components/filters/DateRangeFilter';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import SearchFilter from '../components/filters/SearchFilter';
import Pagination from '../components/Pagination';
import Select from '../components/Select';
import { bidsBreakdown, idleText, interviewsAppliedBy, interviewsBreakdown, keptAlerts, passDetail, rateDetail, rowArrow, setupText, shortDay, sinceDay, windowsMatch } from '../lib/profileList';
import ProfilesBand, { Arrow } from '../components/profiles/ProfilesBand';
import ProfileAlerts from '../components/profiles/ProfileAlerts';

type SortKey = 'lastApply' | 'bids' | 'interviews' | 'rate' | 'pass' | 'score';

const SORT_COLUMNS = [
  ['lastApply', 'Applies'],
  ['bids', 'Bids'],
  ['interviews', 'Interviews'],
  ['rate', 'Interview rate'],
  ['pass', 'Rounds passed'],
  ['score', 'Resume score'],
] as const;

/** Every column of the table, for the loading / error / empty rows. */
const COLUMNS = 12;
/** Number cells: right-aligned with tabular figures, so digits line up down the column. */
const NUM = 'text-right tabular-nums';

const sortValue = (m: api.ProfileMetricsRow | undefined, key: SortKey): number | null => {
  if (!m || m.spanWeeks === 0) return null;
  switch (key) {
    case 'lastApply': return m.lastApply ? Date.parse(m.lastApply) : null;
    case 'bids': return m.bids;
    case 'interviews': return m.interviews;
    case 'rate': return m.interviewsPerBid;
    case 'pass': return m.rounds?.passRate ?? null;
    case 'score': return m.tailorScore?.avg ?? m.matchScore?.avg ?? null;
  }
};

/** "Nov 6, 2026" for an ISO day (or a timestamp's day): a calendar day, the same in every time zone. */
const fmtDay = (iso: string | null | undefined) => formatDate(iso ? iso.slice(0, 10) : null);

/** "today", "yesterday" or "N days ago" for an ISO day, against the viewer's today. */
function daysAgo(iso: string): string {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const n = Math.round((today - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

const scoreCell = (m: api.ProfileMetricsRow) => {
  const parts = [
    m.tailorScore && m.tailorScore.n > 0 ? `Tailor ${fmtScore(m.tailorScore)}` : '',
    m.matchScore && m.matchScore.n > 0 ? `Match ${fmtScore(m.matchScore)}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
};

/** After a control is disabled mid-save the browser drops its focus to the page; put it back once it works again. */
function refocus(el: HTMLElement | null) {
  if (el?.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus();
}

type Acc = {
  _id: string;
  name: string;
  country?: string | null;
  region?: string | null;
  title?: string;
  ownerName?: string;
  ownerImage?: string | null;
  showInGenerate?: boolean;
  archived?: boolean;
  /** Populated owner, or the raw id when the user no longer exists. */
  createdBy?: string | { _id: string };
  /** Setup column: fixed resumes, and tailoring units as the Profile tab reads them (absent from an older server). */
  resumes?: unknown[] | null;
  resumePrompts?: unknown[] | null;
  setupUnits?: api.SetupUnit[];
  setupDefaultId?: string | null;
};

export default function AccountsPage() {
  const navigate = useNavigate();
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
  const profileStatus = filters.status;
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

  const listParams = profileListParams(filters, isAdmin);
  const listKey = JSON.stringify(listParams);
  // A page or filter change keeps the rows on screen (dimmed, busy) until the next ones arrive. Each answer carries
  // the request it answers, so the page can tell the current rows from the previous page's.
  const { data, error: listError, isLoading: listLoading, isValidating: listValidating, mutate } = useSWR(
    legacyDone && !userPending ? (['accounts', listKey] as const) : null,
    async () => ({ ...(await api.listAccounts(listParams)), forKey: listKey }),
    { keepPreviousData: true },
  );
  const firstLoad = !data && !listError;
  const listCurrent = data?.forKey === listKey;
  // The previous rows stay while the next page / filter loads.
  const refreshing = !!data && listLoading;
  // A failed page or filter change replaces the rows; a failed background refresh keeps the current ones.
  const showListError = !!listError && !listCurrent;

  // Metrics load on their own key so the list never waits on them. Archived profiles have none: no request then.
  // A partial or invalid Custom range asks for nothing (the bar says why).
  const metricsParams = profileMetricsParams(filters, today, isAdmin);
  const {
    data: metricsData, error: metricsError, isLoading: metricsLoading, isValidating: metricsValidating, mutate: mutateMetrics,
  } = useSWR(
    profileStatus === 'archived' || !metricsParams || !legacyDone || userPending
      ? null
      : (['account-metrics', rangeDates?.from ?? 'all', rangeDates?.to ?? '', isAdmin ? userId : ''] as const),
    () => api.getProfileMetrics(metricsParams ?? {}),
    { revalidateOnFocus: false }
  );
  const metricsById = useMemo(
    () => new Map((metricsData?.rows ?? []).map((r) => [r.accountId, r])),
    [metricsData]
  );
  // The banners (one owner's list, whatever the date filter): not on the Archived filter or when metrics failed.
  // Kept while the same owner's next date range loads, so the banners don't vanish and the toolbar doesn't jump.
  const lastAlerts = useRef<ReturnType<typeof keptAlerts>>(null);
  lastAlerts.current = keptAlerts(lastAlerts.current, isAdmin ? userId : '',
    metricsData ? metricsData.alerts ?? null : undefined);
  const alerts = profileStatus !== 'archived' && !metricsError && !rangeError ? lastAlerts.current?.alerts ?? null : null;
  const noInterviewIds = useMemo(() => new Map((alerts?.noInterviews ?? []).map((a) => [a.accountId, a])), [alerts]);

  // "All profiles" over the same days (cached on the server for 15 minutes); a failure only hides the comparison.
  const benchParams = profileBenchmarkParams(filters, today);
  const { data: bench } = useSWR(
    profileStatus === 'archived' || !benchParams || !legacyDone
      ? null
      : (['metrics-benchmark', rangeDates?.from ?? 'all', rangeDates?.to ?? ''] as const),
    () => api.getMetricsBenchmark(benchParams ?? { period: 'all' }),
    { revalidateOnFocus: false }
  );
  const compared = !!metricsData && windowsMatch(metricsData, bench) ? bench ?? null : null;
  const comparedFrom = metricsData?.comparedFrom ?? '';

  // The lookup lists every user; /users is paginated (10 by default), which cut the filter short.
  const { data: usersData } = useSWR(isAdmin ? ['users-lookup'] : null, () => api.lookupUsers());
  const users = usersData?.users ?? [];

  const clearFilters = () =>
    patchUrl(Object.fromEntries(PROFILE_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<ProfileKey, string>>);

  // Archive asks first, from the row menu and from the grey banner alike (the profile may not be on this page).
  const archive = async (id: string, name: string) => {
    const done = await confirm({
      title: 'Archive profile?',
      body: <p>Archive "{name}"? It leaves the active list and Generate; you can unarchive it any time.</p>,
      confirmLabel: 'Archive profile',
      tone: 'default',
      action: () => api.updateAccount(id, { archived: true }),
    });
    if (!done) return;
    notify.success(`"${name}" archived`);
    void mutate();
    void mutateMetrics();
  };

  const remove = async (acc: Acc) => {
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
    void mutate();
  };

  // Unarchive needs no question (nothing is lost); the menu item shows it is running and can't be picked twice.
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restore = useAsyncAction(
    async (acc: Acc) => {
      setRestoringId(acc._id);
      try {
        await api.updateAccount(acc._id, { archived: false });
        notify.success(`"${acc.name}" restored`);
        await mutate();
      } finally {
        setRestoringId(null);
      }
    },
    { error: "Couldn't unarchive the profile" },
  );

  // The creator or an admin can archive or delete a profile (the API returns 404 for anyone else).
  const rowActions = (a: Acc) => {
    const edit = { label: 'Edit', onSelect: () => navigate(`/accounts/${a._id}`) };
    const ownerId = typeof a.createdBy === 'object' ? a.createdBy?._id : a.createdBy;
    if (!isAdmin && (!user?.id || ownerId !== user.id)) return [edit];
    return [
      edit,
      a.archived
        ? { label: 'Unarchive', busy: restoringId === a._id, onSelect: () => void restore.run(a) }
        : { label: 'Archive', onSelect: () => void archive(a._id, a.name) },
      { label: 'Delete', danger: true, onSelect: () => void remove(a) },
    ];
  };

  // Six <td>s: Applies, Bids, Interviews, Interview rate, Rounds passed, Resume score.
  const METRIC_COLS = 6;
  const metricCells = (a: Acc): ReactNode => {
    const dashes = (title?: string) => Array.from({ length: METRIC_COLS }, (_, i) => (
      <td key={i} className={`px-4 py-2.5 text-muted ${i > 0 ? NUM : ''}`} title={title}>—</td>
    ));
    if (a.archived) return dashes('No metrics for archived profiles');
    if (metricsError) return dashes("Couldn't load metrics");
    if (rangeError) return dashes(rangeError);
    // An older server (frontend deployed first) ignores from / to and answers with the last 4 weeks: don't show those
    // numbers under the new labels. Newer servers send lastApply on every row (null or a day).
    if (metricsData && metricsData.rows.length > 0 && !('lastApply' in metricsData.rows[0])) {
      return dashes('These metrics need the latest server update. Reload once the backend is deployed.');
    }
    if (metricsLoading) {
      return Array.from({ length: METRIC_COLS }, (_, i) => (
        <td key={i} className="px-4 py-2.5"><div className={`skeleton h-4 w-12 animate-pulse ${i > 0 ? 'ml-auto' : ''}`} aria-hidden /></td>
      ));
    }
    const m = metricsById.get(a._id);
    if (!m) return dashes('Not loaded yet');
    if (m.spanWeeks === 0) return dashes('Not enough history yet');
    const split = (text: string) => <div className="text-micro text-muted">{text}</div>;
    // Totals over the selected range, with the weekly average on a line under them.
    const perWeek = (n: number | null) => `${fmtPerWeek(n)} per week on average`;
    const weekly = (n: number | null) => (n == null ? null : split(`${fmtPerWeek(n)}/wk avg`));
    return (
      <>
        <td
          className="px-4 py-2.5 whitespace-nowrap"
          title={m.firstApply ? `First apply ${fmtDay(m.firstApply)} · last apply ${fmtDay(m.lastApply)}` : 'No bids yet'}
        >
          {m.firstApply ? (
            <>
              <div>{fmtDay(m.firstApply)}</div>
              {m.lastApply && split(`last: ${daysAgo(m.lastApply)}`)}
            </>
          ) : <span className="text-muted">—</span>}
        </td>
        <td
          className={`px-4 py-2.5 whitespace-nowrap ${NUM}`}
          title={allTime ? `${perWeek(m.bidsPerWeek)}. ${selfSinceNote}` : perWeek(m.bidsPerWeek)}
        >
          <div>{fmtCount(m.bids)}</div>
          {weekly(m.bidsPerWeek)}
          {bidsBreakdown(m) && (
            <div className="ml-auto max-w-[16rem] whitespace-normal text-micro text-muted">{bidsBreakdown(m)}</div>
          )}
        </td>
        <td
          className={`px-4 py-2.5 whitespace-nowrap ${NUM}`}
          title={`Who took the interviews: self or each caller. ${
            interviewsAppliedBy(m) ? `Who applied for the jobs: ${interviewsAppliedBy(m)}. ` : ''}${perWeek(m.interviewsPerWeek)}`}
        >
          <div>
            {fmtCount(m.interviews)}
            {noInterviewIds.has(a._id) && (
              <span className="badge-danger ml-1 px-1.5 py-0 text-micro">
                No interviews for {idleText(noInterviewIds.get(a._id)!) ?? '14 days'}
              </span>
            )}
          </div>
          {weekly(m.interviewsPerWeek)}
          {interviewsBreakdown(m) && (
            <div className="ml-auto max-w-[16rem] whitespace-normal text-micro text-muted">{interviewsBreakdown(m)}</div>
          )}
        </td>
        {rateTd(m)}
        {passTd(m)}
        {scoreTd(m)}
      </>
    );
  };

  // ▲ / ▼ against all profiles over the compared window, only when the benchmark measured the same days. When the
  // window starts after the range (All time, or a range from before the launch day), the cell's number covers other
  // days than the arrow: the arrow then goes on its own line with the value it judged ("▼ 0.31% since Nov 5").
  const arrowSince = sinceDay(rangeDates?.from ?? null, metricsData?.comparedFrom);
  const arrow = (kind: 'rate' | 'pass' | 'tailor', m: api.ProfileMetricsRow): ReactNode => {
    const a = compared ? rowArrow(kind, m.compare, compared, comparedFrom) : null;
    if (!a) return null;
    if (!arrowSince) return <span className="relative"><Arrow dir={a.dir} title={a.title} /></span>;
    return (
      <div className="relative text-micro text-muted whitespace-nowrap">
        <Arrow dir={a.dir} title={a.title} /> {a.value} since {shortDay(arrowSince)}
      </div>
    );
  };

  // Rounds passed ÷ rounds decided in the range (home assessments left out, as on the Metrics tab).
  const passTd = (m: api.ProfileMetricsRow): ReactNode => {
    const r = m.rounds;
    const detail = passDetail(r, m.interviews);
    if (!r || r.passRate == null) {
      return (
        <td className={`px-4 py-2.5 whitespace-nowrap text-muted ${NUM}`}>
          <div>—</div>
          {detail && <div className="text-micro">{detail}</div>}
        </td>
      );
    }
    return (
      <td className={`px-4 py-2.5 whitespace-nowrap ${NUM}`} title={`${fmtCount(r.passed)} of ${fmtCount(r.decided)} interview rounds with a result were passed`}>
        <div>{Math.round(r.passRate * 100)}%{arrow('pass', m)}</div>
        <div className="text-micro text-muted">{detail}</div>
      </td>
    );
  };

  const setupTd = (a: Acc): ReactNode => {
    const s = setupText(a);
    return (
      <td className="px-4 py-2.5 whitespace-nowrap" title={s.warnings.length ? s.warnings.join('\n') : undefined}>
        <span className={s.text === '—' ? 'text-muted' : ''}>{s.text}</span>
        {s.warnings.length > 0 && (
          // Above the row's stretched link, so the tooltip with the warnings still shows.
          <div className="relative flex items-center gap-1 text-micro text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">Setup warnings: {s.warnings.join('; ')}</span>
            <span aria-hidden>{s.warnings.length === 1 ? '1 warning' : `${s.warnings.length} warnings`}</span>
          </div>
        )}
      </td>
    );
  };

  // Every interview ÷ every bid in the range (self and bidder together). Fewer than 30 bids is too few to rank: the
  // rate is muted and the line under it says so (not only the tooltip).
  const rateTd = (m: api.ProfileMetricsRow): ReactNode => {
    if (m.interviewsPerBid == null) {
      return <td className={`px-4 py-2.5 text-muted ${NUM}`}>—<div className="text-micro">no bids</div></td>;
    }
    return (
      <td
        className={`px-4 py-2.5 whitespace-nowrap ${NUM} ${m.lowVolume ? 'text-muted' : ''}`}
        title={`${fmtCount(m.interviews)} interviews ÷ ${fmtCount(m.bids)} bids`
          + (m.lowVolume ? ' · fewer than 30 bids, too few to rank' : '')}
      >
        <div>{fmtRate(m.interviewsPerBid)}{arrow('rate', m)}</div>
        <div className="text-micro text-muted">{rateDetail(m.interviews, m.bids)}{m.lowVolume ? ' · under 30, too few to rank' : ''}</div>
      </td>
    );
  };

  // Resume score: the same in every range.
  const scoreTd = (m: api.ProfileMetricsRow): ReactNode => (
    <td
      className={`px-4 py-2.5 whitespace-nowrap ${NUM}`}
      title={
        scoreCell(m) === '—'
          ? 'No scored resumes yet'
          : `Tailor: average of ${m.tailorScore?.n ?? 0} scored tailored resumes · `
            + `Match: average of ${m.matchScore?.n ?? 0} applies with an uploaded resume`
      }
    >
      <div>{scoreCell(m)}{arrow('tailor', m)}</div>
      {tailoredText(m.tailoredResumes) && (
        <div className="text-micro text-muted">{tailoredText(m.tailoredResumes)}</div>
      )}
    </td>
  );

  // Generate saves on change: the new value shows at once, the box is disabled with a spinner while it saves (one
  // request per row at a time), and the old value comes back if the save fails.
  const [generatePending, setGeneratePending] = useState<Record<string, boolean>>({});
  const generateSaving = useRef(new Set<string>());
  const toggleShowInGenerate = async (acc: Acc, box: HTMLInputElement) => {
    if (generateSaving.current.has(acc._id)) return;
    generateSaving.current.add(acc._id);
    const next = acc.showInGenerate === false;
    setGeneratePending((p) => ({ ...p, [acc._id]: next }));
    try {
      await api.updateAccount(acc._id, { showInGenerate: next });
      await mutate();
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

  const rawAccounts = useMemo(() => (data?.accounts as Acc[] | undefined) ?? [], [data]);
  const pagination = data?.pagination;
  // The server pages the list and the metrics come from a separate, range-dependent request, so sorting happens here
  // and can only be honest when every profile is on this page: with more pages the headers don't sort (the hint says
  // how to get one page). ponytail: a server-side sort would need the whole metrics pipeline inside GET /accounts.
  const multiPage = (pagination?.totalPages ?? 1) > 1;
  const activeSort = multiPage ? null : sort;
  const accounts = useMemo(() => {
    const sort = activeSort;
    if (!sort) return rawAccounts;
    const val = (a: Acc) => (a.archived ? null : sortValue(metricsById.get(a._id), sort.key));
    const sign = sort.dir === 'desc' ? -1 : 1;
    return rawAccounts.toSorted((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
      return (x - y) * sign;
    });
  }, [rawAccounts, activeSort, metricsById]);
  const sortLabel = activeSort ? SORT_COLUMNS.find(([k]) => k === activeSort.key)?.[1] ?? '' : '';
  const sortWords = activeSort
    ? `Sorted by ${sortLabel.toLowerCase()}, ${activeSort.key === 'lastApply'
      ? (activeSort.dir === 'desc' ? 'newest' : 'oldest')
      : (activeSort.dir === 'desc' ? 'highest' : 'lowest')} first, across all ${fmtCount(pagination?.total ?? accounts.length)} profiles.`
    : '';

  // The band: one owner's profiles (every non-admin; an admin with a user picked) vs all profiles. An older server
  // sends no `mine`: no band. Left out when the list itself is empty (the empty state says it all).
  let band: ReactNode = null;
  const listEmpty = !!data && !showListError && rawAccounts.length === 0;
  if ((!isAdmin || userId) && profileStatus !== 'archived' && !rangeError && !listEmpty && metricsData && 'mine' in metricsData) {
    const whose = isAdmin && userId !== user?.id ? 'These' : 'Your';
    if (!metricsData.comparedFrom) {
      band = <p role="status" className="text-xs text-muted">Nothing to compare with other users in this range.</p>;
    } else if (!metricsData.mine) {
      band = <p role="status" className="text-xs text-muted">{whose} profiles have no bids in this range yet.</p>;
    } else if (compared) {
      const rangeLabel = filters.range === 'custom'
        ? `${fmtDay(filters.from)} – ${fmtDay(filters.to)}`
        : PROFILE_PRESETS.find((o) => o.value === filters.range)?.label ?? '';
      band = (
        <ProfilesBand
          whose={whose}
          mine={metricsData.mine}
          all={compared}
          rangeLabel={rangeLabel}
          total={metricsData.rows.length}
          from={metricsData.comparedFrom}
          to={metricsData.comparedTo ?? metricsData.comparedFrom}
          regionTops={metricsData.regionTops}
          benchTops={compared.regionTops}
        />
      );
    }
  }

  // What an empty list means here: filters that match nothing, one owner without profiles, or no profiles at all.
  const listFiltered = !!filters.q || profileStatus !== 'active' || !!filters.region;
  const ownerName = isAdmin && userId ? users.find((u) => u._id === userId)?.name || 'This user' : null;
  const emptyState = (() => {
    if (filters.q) {
      return <EmptyState compact title={`No profiles match "${filters.q}"`} description="Check the spelling, or clear the filters." action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>} />;
    }
    if (profileStatus === 'archived') {
      return <EmptyState compact title={ownerName ? `${ownerName} has no archived profiles` : 'No archived profiles'} description="Archived profiles show up here, with their history kept." />;
    }
    if (listFiltered) {
      return <EmptyState compact title="No profiles match these filters" action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>} />;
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profiles"
        action={<>
          <Link to="/accounts/shared-prompts" className="btn-outline">Shared prompts</Link>
          <Link to="/accounts/new" className="btn"><Plus className="h-4 w-4" aria-hidden />New profile</Link>
        </>}
      />

      {alerts && (
        <ProfileAlerts
          alerts={alerts}
          warningsFor={(id) => {
            const acc = rawAccounts.find((x) => x._id === id);
            return acc ? setupText(acc).warnings : [];
          }}
          onArchive={(id, name) => void archive(id, name)}
        />
      )}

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
        <FilterField label="Status" htmlFor={`${filterId}-status`} width="w-36">
          <Select
            id={`${filterId}-status`}
            className="w-full text-sm"
            value={filters.status}
            onChange={(v) => patchUrl({ status: v })}
            options={PROFILE_STATUS_OPTIONS}
          />
        </FilterField>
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
        {/* The next page or filter is on its way (the rows below are dimmed meanwhile). */}
        <span className="flex h-[38px] w-4 items-center" aria-hidden="true">
          {refreshing && <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />}
        </span>
      </FilterBar>

      {filters.q && !showListError && (
        <div role="status" className="text-sm text-muted">
          {pagination && listCurrent ? (
            <>
              Found {pagination.total} result{pagination.total !== 1 ? 's' : ''} for "{filters.q}"
              {pagination.total > 0 && (
                <span className="ml-2">
                  (Showing {((pagination.page - 1) * pagination.limit) + 1} to{' '}
                  {Math.min(pagination.page * pagination.limit, pagination.total)})
                </span>
              )}
            </>
          ) : (
            `Searching for "${filters.q}"…`
          )}
        </div>
      )}

      {metricsError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
          Couldn't load the metrics columns.
          <Button variant="outline" size="sm" onClick={() => void mutateMetrics()} busy={metricsValidating} busyLabel="Retrying…">
            Retry
          </Button>
        </div>
      )}

      {band}

      {(multiPage || listError && listCurrent) && (
        <div className="space-y-1">
          {multiPage && (
            <p className="hint">Sorting works when every profile fits on one page: show more per page or narrow the filters to sort.</p>
          )}
          {listError && listCurrent && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
              Couldn't refresh the list; these rows may be out of date.
              <Button variant="outline" size="sm" onClick={() => void mutate()} busy={listValidating} busyLabel="Retrying…">
                Retry
              </Button>
            </div>
          )}
        </div>
      )}
      <p role="status" className="text-xs text-muted empty:hidden">{sortWords}</p>

      <div
        className="table-wrap refresh-region"
        role="region"
        aria-label="Profiles"
        // Keyboard users can scroll the wide table (Modern Web Guidance `responsive-table`).
        tabIndex={0}
        aria-busy={refreshing || undefined}
      >
        <table className="min-w-full text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className="min-w-[10rem] px-4 py-2.5">Name</th>
              <th scope="col" className="px-4 py-2.5">Region</th>
              {SORT_COLUMNS.map(([key, label]) => (
                <th
                  key={key}
                  scope="col"
                  className={`px-4 py-2.5 whitespace-nowrap ${key === 'lastApply' ? '' : 'text-right'}`}
                  aria-sort={activeSort?.key === key ? (activeSort.dir === 'desc' ? 'descending' : 'ascending') : undefined}
                  title={allTime && key === 'bids' ? selfSinceNote : undefined}
                >
                  {multiPage ? label : (
                    <button
                      type="button"
                      className="rounded uppercase tracking-wide hover:underline"
                      aria-description="Sortable"
                      onClick={() => toggleSort(key)}
                    >
                      {label}
                      {activeSort?.key === key && <span aria-hidden> {activeSort.dir === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  )}
                </th>
              ))}
              <th scope="col" className="px-4 py-2.5">Setup</th>
              <th scope="col" className="px-4 py-2.5">Owner</th>
              <th scope="col" className="px-4 py-2.5 w-24 text-center" title="Include in Resume Generator profile picker">
                Generate
              </th>
              <th scope="col" className="px-4 py-2.5 w-20">Actions</th>
            </tr>
          </thead>
          <tbody>
            {showListError ? (
              <TableStateRow colSpan={COLUMNS} error={listError} errorTitle="Couldn't load profiles" onRetry={() => void mutate()} retrying={listValidating} />
            ) : firstLoad ? (
              <TableStateRow colSpan={COLUMNS} loading skeletonRows={5} />
            ) : accounts.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS}>{emptyState}</td>
              </tr>
            ) : accounts.map((a) => {
              const generatePick = generatePending[a._id];
              const generateSavingNow = generatePick !== undefined;
              return (
                // The name is the row's one link, stretched over the row by its ::after; the checkbox, menu, arrows and
                // warnings sit above it (relative).
                <tr
                  key={a._id}
                  className={`table-row relative transition-colors ${a.archived ? 'text-muted' : ''} ${
                    noInterviewIds.has(a._id) ? 'bg-red-50 dark:bg-red-950/30' : ''}`}
                >
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/accounts/${a._id}`}
                      className="break-words hover:underline focus-visible:outline-0 after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-sky-600 dark:focus-visible:after:outline-sky-400"
                    >
                      {a.name}
                    </Link>
                    {a.archived && profileStatus !== 'archived' && (
                      <span className="badge-neutral ml-2">Archived</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {a.country || a.region ? (
                      <span className="inline-flex items-center gap-1.5">
                        {a.country && <span role="img" aria-label={countryName(a.country)} title={countryName(a.country)}>{countryFlag(a.country)}</span>}
                        <span className="text-muted">{a.region || '—'}</span>
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  {metricCells(a)}
                  {setupTd(a)}
                  <td className="px-4 py-2.5"><NameWithAvatar name={a.ownerName} imageUrl={a.ownerImage} /></td>
                  <td className="px-4 py-2.5">
                    <div className="relative flex items-center justify-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={generatePick ?? a.showInGenerate !== false}
                        disabled={generateSavingNow}
                        aria-busy={generateSavingNow || undefined}
                        onChange={(e) => void toggleShowInGenerate(a, e.currentTarget)}
                        title="Show this profile in Resume Generator"
                        aria-label={`Show ${a.name} in Resume Generator`}
                        className="h-4 w-4 disabled:cursor-progress"
                      />
                      {generateSavingNow && <Spinner size="xs" className="text-sky-600 dark:text-sky-400" />}
                    </div>
                  </td>
                  <td className="relative px-4 py-2.5">
                    <ActionMenu label={`Actions for ${a.name}`} items={rowActions(a)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Pagination
        info={showListError ? undefined : pagination}
        // After a failed page the pager shows the last good page; a click on the failed page retries it.
        onPage={(page) => (showListError && page === filters.page ? void mutate() : patchUrl({ page: String(page) }))}
        pageSize={filters.size}
        onPageSize={(size) => patchUrl({ size: String(size) })}
        label="Profiles pagination"
        loading={listLoading}
      />

      {confirmDialog}
    </div>
  );
}
