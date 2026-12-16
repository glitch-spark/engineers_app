import useSWR from 'swr';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import * as api from '../api/endpoints';
import type { ConsolidatedLeaderboard, ConsolidatedLeaderboardUser, InterviewStageBreakdownItem } from '../api/endpoints';
import { useAuth } from '../auth/useAuth';
import NameWithAvatar from '../components/NameWithAvatar';
import PageHeader from '../components/PageHeader';
import { SkeletonCard, SkeletonTable } from '../components/LoadingSpinner';
import { ErrorState, RefreshSpinner } from '../components/states';
import { useDataFor } from '../lib/useDataFor';
import { Delta, RankChip, TargetCell, MiniTrend, TrendLegend, fmtConversion } from '../lib/leaderboardUI';

type SortKey = 'bids' | 'interviews' | 'conversion';

const RANGES: { value: string; label: string }[] = [
  { value: 'week', label: 'Mon–Sat' },
  { value: '30', label: '30d' },
  { value: '90', label: '90d' },
  { value: '365', label: '1y' },
];

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const range = params.get('range') || 'week';
  const setRange = (r: string) => {
    const next = new URLSearchParams(params);
    next.set('range', r);
    setParams(next, { replace: true });
  };

  const [sortKey, setSortKey] = useState<SortKey>('conversion');

  // A range switch keeps the last table on screen (dimmed, busy) until the new one is in.
  const key = ['leaderboard-consolidated', range] as const;
  const { data: kept, isLoading, isValidating, error, mutate } = useSWR(
    key,
    () => api.getLeaderboardConsolidated(range),
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  // The kept table is the previous range's: after a failed switch show the error, not those numbers under this range.
  const current = useDataFor(key, kept);
  const data = error && !current ? undefined : kept;
  const refreshing = !!data && isLoading;

  const sortedUsers = useMemo(() => {
    const users = data?.users ?? [];
    return users.toSorted((a, b) => {
      // conversion sort: qualifiers first
      if (sortKey === 'conversion') {
        if (a.qualifiesConversion !== b.qualifiesConversion) return a.qualifiesConversion ? -1 : 1;
      }
      return b[sortKey] - a[sortKey];
    });
  }, [data, sortKey]);

  const isAdmin = user?.role === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leaderboard"
        action={
          <div className="flex items-center gap-2">
            {refreshing && <RefreshSpinner label="Loading the leaderboard…" />}
            <div className="segmented" role="group" aria-label="Date range">
              {RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={range === r.value}
                  onClick={() => setRange(r.value)}
                  className={
                    'segmented-btn ' +
                    (range === r.value ? 'segmented-btn-active' : '')
                  }
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {error && !data && (
        <ErrorState title="Couldn't load the leaderboard" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}

      {!data && !error && (
        <div className="space-y-6" role="status" aria-label="Loading the leaderboard">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <SkeletonCard /><SkeletonCard /><SkeletonCard />
          </div>
          <div className="panel p-4"><SkeletonTable rows={6} /></div>
        </div>
      )}

      {data && (
        <div className="refresh-region space-y-6" aria-busy={refreshing || undefined}>
          {/* Champion cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <TailorBidderChampionCard users={data.users} showPlanTailor={range === 'week'} />
            <InterviewChampionCard users={data.users} />
            <ConversionChampionCard users={data.users} minBids={data.conversionMinBids} />
          </div>

          {/* Personal panel (non-admin only) */}
          {user && !isAdmin && data.yourStats && (
            <YourStats
              stats={data.yourStats}
              range={data.label}
              showPlanTailor={range === 'week'}
              breakdown={
                data.yourStats.interviewBreakdown
                ?? data.users.find((u) => u.userId === user.id)?.interviewBreakdown
              }
            />
          )}

          {/* Table */}
          <div className="table-wrap">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  Leaderboard, {data.label}. Column headers for Bids, Interviews and Conversion are buttons that sort the table.
                </caption>
                <thead className="table-head">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left w-12">#</th>
                    <th scope="col" className="px-4 py-2 text-left">User</th>
                    <ColHeader label="Bids" active={sortKey === 'bids'} onClick={() => setSortKey('bids')} />
                    <ColHeader label="Interviews" active={sortKey === 'interviews'} onClick={() => setSortKey('interviews')} />
                    <ColHeader label="Conversion" active={sortKey === 'conversion'} onClick={() => setSortKey('conversion')} />
                    <th scope="col" className="px-4 py-2 text-center text-xs uppercase tracking-wide">
                      Trend (8 weeks)
                      <div className="mt-0.5 text-micro text-muted"><TrendLegend /></div>
                    </th>
                  </tr>
                </thead>
                <tbody className="row-divider">
                  {sortedUsers.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-muted">No qualifying users yet.</td></tr>
                  )}
                  {sortedUsers.map((u, idx) => {
                    const isMe = u.userId === user?.id;
                    // Sorted by conversion, people under the minimum bids are listed after the ranked ones, unnumbered.
                    const unranked = sortKey === 'conversion' && !u.qualifiesConversion;
                    return (
                      <tr key={u.userId} className={'table-row ' + (isMe ? 'table-row-me' : '')}>
                        <td className="px-4 py-2 text-center text-body tabular-nums">
                          {unranked ? <><span aria-hidden className="text-faint">—</span><span className="sr-only">not ranked</span></> : idx + 1}
                        </td>
                        <td className="px-4 py-2 text-strong">
                          <NameWithAvatar name={u.name} imageUrl={u.image} />
                          {isMe && <span className="ml-2 text-micro uppercase tracking-wider text-sky-700 dark:text-sky-400 font-semibold">you</span>}
                        </td>
                        <MetricCell
                          value={u.bids}
                          target={u.bidsTarget}
                          prev={u.prevBids}
                          rank={u.rank_bids}
                          showTarget={range === 'week' && !(u.bidsPlan || u.bidsTailor)}
                          bidsPlan={range === 'week' ? u.bidsPlan : undefined}
                          bidsTailor={range === 'week' ? u.bidsTailor : undefined}
                        />
                        <MetricCell
                          value={u.interviews}
                          target={u.interviewsTarget}
                          prev={u.prevInterviews}
                          rank={u.rank_interviews}
                          showTarget={range === 'week'}
                          canceled={u.interviewsCanceled}
                          breakdown={u.interviewBreakdown}
                          valueClassName="text-emerald-700 dark:text-emerald-400"
                        />
                        <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
                          {u.qualifiesConversion ? (
                            <>
                              <span className="font-semibold text-strong">{fmtConversion(u.conversion)}</span>
                              <div className="text-micro text-faint flex items-center justify-end gap-1">
                                <RankChip rank={u.rank_conversion} />
                                <Delta cur={u.conversion} prev={u.prevConversion} rate />
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-faint">
                              {data.conversionMinBids}+ bids needed
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 align-middle">
                          <MiniTrend data={u.trend} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ColHeader({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <th
      scope="col"
      aria-sort={active ? 'descending' : undefined}
      className={`px-4 py-2 text-right uppercase tracking-wide ${active ? 'text-sky-700 dark:text-sky-400' : 'text-muted'}`}
    >
      <button
        type="button"
        onClick={onClick}
        className="cursor-pointer select-none rounded uppercase tracking-wide"
      >
        {label} {active && <span aria-hidden>▾</span>}
      </button>
    </th>
  );
}

function formatInterviewBreakdown(items?: InterviewStageBreakdownItem[]): string {
  return (items ?? [])
    .filter((x) => x.count > 0)
    .map((x) => `${x.label} ${x.count}`)
    .join(', ');
}

function MetricCell({
  value, target, prev, rank, showTarget, canceled, breakdown, valueClassName, bidsPlan, bidsTailor,
}: {
  value: number; target: number; prev: number; rank?: number; showTarget: boolean;
  canceled?: number;
  breakdown?: InterviewStageBreakdownItem[];
  valueClassName?: string;
  bidsPlan?: number;
  bidsTailor?: number;
}) {
  const showPlanTailor = bidsPlan !== undefined || bidsTailor !== undefined;
  const breakdownText = formatInterviewBreakdown(breakdown);
  return (
    <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">
      {showPlanTailor ? (
        <span className="font-semibold text-strong">
          Tailor {bidsTailor ?? 0}
          <span className="text-faint font-medium"> / Plan {bidsPlan ?? 0}</span>
        </span>
      ) : (
        <>
          <span className={`font-semibold ${valueClassName || 'text-strong'}`}>{value.toLocaleString()}</span>
          {breakdownText && (
            <span className="text-xs font-medium text-muted">({breakdownText})</span>
          )}
          {showTarget && target > 0 && !breakdownText && (
            <span className="text-faint text-xs font-medium"> / {target}</span>
          )}
        </>
      )}
      {(canceled ?? 0) > 0 && (
        <span className="ml-1 text-xs font-semibold text-red-700 dark:text-red-400">
          · {canceled} canceled
        </span>
      )}
      <div className="text-micro flex items-center justify-end gap-1 mt-0.5">
        <RankChip rank={rank} />
        {showTarget && !showPlanTailor && <TargetCell value={value} target={target} />}
        {showPlanTailor && (bidsPlan ?? 0) > 0 && (
          <TargetCell value={bidsTailor ?? 0} target={bidsPlan ?? 0} />
        )}
        <Delta cur={value} prev={prev} />
      </div>
    </td>
  );
}

function tailorScore(u: ConsolidatedLeaderboardUser): number {
  return u.bidsTailor ?? u.bids ?? 0;
}

/** The people sharing the top value, A–Z (none when the top is 0). */
function topTied(users: ConsolidatedLeaderboardUser[], value: (u: ConsolidatedLeaderboardUser) => number) {
  if (!users.length) return [];
  const max = Math.max(...users.map(value));
  if (max <= 0) return [];
  return users.filter((u) => value(u) === max).toSorted((a, b) => a.name.localeCompare(b.name));
}

/** One champion card: the top number and who holds it. A tie lists everyone tied; picking a name shows their
 *  details (the number is the same for all of them). */
function ChampionCard({ title, tied, empty, children }: {
  title: string;
  tied: ConsolidatedLeaderboardUser[];
  empty: string;
  children: (winner: ConsolidatedLeaderboardUser) => ReactNode;
}) {
  const [idx, setIdx] = useState(0);
  const tieKey = tied.map((u) => u.userId).join('|');
  useEffect(() => {
    setIdx(0);
  }, [tieKey]);
  const heading = (
    <div role="heading" aria-level={2} className="flex items-center gap-2 text-xs text-muted">
      <Trophy size={12} className="text-amber-600 dark:text-amber-400" aria-hidden /> {title}
    </div>
  );
  if (tied.length === 0) {
    return (
      <div className="panel p-4">
        {heading}
        <div className="mt-2 text-sm text-muted italic">{empty}</div>
      </div>
    );
  }
  const winner = tied[Math.min(idx, tied.length - 1)];
  return (
    <div className="panel p-4">
      {heading}
      <div className="mt-2 text-2xl font-bold text-strong tabular-nums leading-tight">{children(winner)}</div>
      {tied.length > 1 && <p className="mt-1 text-xs text-muted">{`Tied: ${tied.length} people`}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {tied.length === 1 ? <NameWithAvatar name={winner.name} imageUrl={winner.image} size="sm" /> : tied.map((u, i) => {
          const focused = u === winner;
          return (
            <button
              key={u.userId}
              type="button"
              onClick={() => setIdx(i)}
              className={`rounded-md px-1 py-0.5 transition-colors ${
                focused
                  ? 'ring-1 ring-sky-500 bg-sky-50 dark:bg-sky-950/40'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
              aria-pressed={focused}
              title={focused ? u.name : `Show ${u.name}'s details`}
            >
              <NameWithAvatar name={u.name} imageUrl={u.image} size="sm" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TailorBidderChampionCard({ users, showPlanTailor }: { users: ConsolidatedLeaderboardUser[]; showPlanTailor: boolean }) {
  const tied = useMemo(() => topTied(users, tailorScore), [users]);
  return (
    <ChampionCard title="Top tailor bidder" tied={tied} empty="No qualifying user yet">
      {(w) => (showPlanTailor ? (
        <>
          Tailor {tailorScore(w)}
          <span className="text-base font-medium text-muted"> / Plan {w.bidsPlan ?? 0}</span>
        </>
      ) : tailorScore(w))}
    </ChampionCard>
  );
}

function InterviewChampionCard({ users }: { users: ConsolidatedLeaderboardUser[] }) {
  const tied = useMemo(() => topTied(users, (u) => u.interviews), [users]);
  return (
    <ChampionCard title="Top interviewer" tied={tied} empty="No qualifying user yet">
      {(w) => {
        const breakdownText = formatInterviewBreakdown(w.interviewBreakdown);
        const canceled = w.interviewsCanceled ?? 0;
        return (
          <>
            {w.interviews}
            {breakdownText && <span className="ml-1 text-sm font-medium text-muted">({breakdownText})</span>}
            {canceled > 0 && <span className="ml-1 text-sm font-semibold text-red-700 dark:text-red-400">· {canceled} canceled</span>}
          </>
        );
      }}
    </ChampionCard>
  );
}

function ConversionChampionCard({ users, minBids }: { users: ConsolidatedLeaderboardUser[]; minBids: number }) {
  const tied = useMemo(() => topTied(users.filter((u) => u.qualifiesConversion), (u) => u.conversion), [users]);
  return (
    <ChampionCard title="Top conversion" tied={tied} empty={`No qualifying user yet (${minBids}+ bids needed)`}>
      {(w) => (
        <>
          {fmtConversion(w.conversion)}
          <span className="ml-1.5 text-sm font-medium text-muted">({w.interviews}/{w.bids})</span>
        </>
      )}
    </ChampionCard>
  );
}

function YourStats({ stats, range, showPlanTailor, breakdown }: {
  stats: NonNullable<ConsolidatedLeaderboard['yourStats']>;
  range: string;
  showPlanTailor?: boolean;
  breakdown?: InterviewStageBreakdownItem[];
}) {
  return (
    <div className="banner-info">
      <div role="heading" aria-level={2} className="text-xs font-medium text-sky-800 dark:text-sky-300 mb-2">Your numbers — {range}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatBlock
          label="Bids"
          value={stats.bids}
          target={stats.bidsTarget}
          rank={stats.rankBids}
          prev={stats.prevBids}
          bidsPlan={showPlanTailor ? stats.bidsPlan : undefined}
          bidsTailor={showPlanTailor ? stats.bidsTailor : undefined}
        />
        <StatBlock
          label="Interviews"
          value={stats.interviews}
          target={stats.interviewsTarget}
          rank={stats.rankInterviews}
          prev={stats.prevInterviews}
          canceled={stats.interviewsCanceled}
          breakdown={breakdown ?? stats.interviewBreakdown}
        />
        <StatBlock
          label="Conversion"
          value={stats.conversion}
          rank={stats.rankConversion}
          prev={stats.prevConversion}
          isConversion
        />
      </div>
    </div>
  );
}

function StatBlock({
  label, value, target, rank, prev, isConversion, canceled, breakdown, bidsPlan, bidsTailor,
}: {
  label: string;
  value: number;
  target?: number;
  rank?: number;
  prev: number;
  isConversion?: boolean;
  canceled?: number;
  breakdown?: InterviewStageBreakdownItem[];
  bidsPlan?: number;
  bidsTailor?: number;
}) {
  const showPlanTailor = !isConversion && (bidsPlan !== undefined || bidsTailor !== undefined);
  const display = isConversion ? fmtConversion(value) : value.toLocaleString();
  const breakdownText = formatInterviewBreakdown(breakdown);
  return (
    <div>
      <div className="text-micro uppercase tracking-wide text-sky-700 dark:text-sky-400">{label}</div>
      <div className="text-xl font-bold tabular-nums">
        {showPlanTailor ? (
          <span className="text-strong">
            Tailor {bidsTailor ?? 0}
            <span className="text-sm font-medium text-muted"> / Plan {bidsPlan ?? 0}</span>
          </span>
        ) : (
          <>
            <span className={isConversion ? 'text-strong' : 'text-emerald-700 dark:text-emerald-400'}>{display}</span>
            {!isConversion && breakdownText && (
              <span className="text-sm font-medium text-muted">({breakdownText})</span>
            )}
            {!isConversion && (canceled ?? 0) > 0 && (
              <span className="ml-1 text-sm font-semibold text-red-700 dark:text-red-400">
                · {canceled} canceled
              </span>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-micro text-muted mt-0.5">
        {rank && <span className="font-semibold text-body">#{rank}</span>}
        {!isConversion && !showPlanTailor && target && target > 0 && <TargetCell value={value} target={target} />}
        {showPlanTailor && (bidsPlan ?? 0) > 0 && (
          <TargetCell value={bidsTailor ?? 0} target={bidsPlan ?? 0} />
        )}
        <Delta cur={value} prev={prev} rate={isConversion} />
      </div>
    </div>
  );
}
