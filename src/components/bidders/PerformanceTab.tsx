// The Performance tab (design 2026-12-15): how the work is going, for the owner's bidders AND the owner's own
// profiles, ranked in one table. It reuses the page's /bids/performance result — the same request the other tabs
// make — and adds only the platform-comparison card, which moved here with the table.
import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { BidPerformance } from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import type { BidderPeriodRequest } from '../../lib/bidderFilters';
import { cardOpen } from '../../lib/bidderPage';
import { perfRows, type PerfRow } from '../../lib/perfRows';
import { useDataFor } from '../../lib/useDataFor';
import { SkeletonTable } from '../LoadingSpinner';
import { ErrorState, InlineError, SlotSkeleton } from '../states';
import BiddersBand from './BiddersBand';
import PerformanceTable from './PerformanceTable';

const CARD_KEY = 'bidders.card.open';

type Props = {
  /** The period the bar asks for (null while a Custom range is incomplete or invalid), and its result. */
  request: BidderPeriodRequest | null;
  data: BidPerformance | undefined;
  /** `data` is the last period's, kept on screen (dimmed, busy) while the asked one loads. */
  refreshing?: boolean;
  error: unknown;
  retrying?: boolean;
  onRetry: () => void;
  /** The owner whose team this is ('' = every owner, or staff's own: the server decides). */
  ownerId: string;
  /** All owners (admin): the table gets an Owner column and self rows drop the repeated owner name. */
  allOwners: boolean;
  onOpenBidder: (id: string, week: string) => void;
  onOpenProfile: (accountId: string) => void;
  renderStatus: (row: PerfRow) => React.ReactNode;
  renderActions: (row: PerfRow) => React.ReactNode;
  empty: React.ReactNode;
};

export default function PerformanceTab({
  request, data, refreshing = false, error, retrying = false, onRetry, ownerId, allOwners,
  onOpenBidder, onOpenProfile, renderStatus, renderActions, empty,
}: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [open, setOpen] = useState(() => cardOpen(CARD_KEY));
  const toggleCard = () => setOpen((o) => {
    const next = !o;
    try { localStorage.setItem(CARD_KEY, next ? '1' : '0'); } catch { /* a blocked localStorage must not break the card */ }
    return next;
  });

  // An admin who has not picked an owner has no "mine" to compare, so the card is off for them.
  const insightsKey = !request || (isAdmin && !ownerId)
    ? null
    : (['bid-insights', request.period, request.date ?? '', request.to ?? '', request.weeks ?? 1, ownerId] as const);
  const insights = useSWR(
    insightsKey,
    () => api.getBidInsights({ ...request!, ownerId: ownerId || undefined }),
    { keepPreviousData: true },
  );
  // After a failed period / owner change SWR still holds the previous one's numbers: not this period's answer.
  const insightsCurrent = useDataFor(insightsKey, insights.data);
  const anchor = data ? (data.payWeek?.days[0]?.day ?? data.end) : '';

  const rows = data ? perfRows(data, user?.id, allOwners) : [];

  return (
    <section className="space-y-4" aria-label="Performance">
      {!request ? (
        <div className="panel p-4 text-sm text-muted">Pick a valid date range to see performance.</div>
      ) : error ? (
        <ErrorState title="Couldn't load performance" error={error} onRetry={onRetry} retrying={retrying} />
      ) : !data ? (
        <div className="table-wrap p-4" aria-busy="true">
          <span role="status" className="sr-only">Loading performance…</span>
          <SkeletonTable rows={5} />
        </div>
      ) : rows.length === 0 ? (
        empty
      ) : (
        <div className="refresh-region space-y-4" aria-busy={refreshing || undefined}>
          {/* The comparison band keeps its one-line place while it loads, so the table below doesn't jump. */}
          {insightsKey && (insights.data && insightsCurrent ? (
            insights.data.mine && insights.data.platform && (
              <BiddersBand
                insights={insights.data}
                whose={isAdmin && ownerId && ownerId !== user?.id ? 'These' : 'Your'}
                total={data.bidders.filter((b) => b.status === 'active').length}
                onOpenBidder={(id) => onOpenBidder(id, anchor)}
                open={open}
                onToggle={toggleCard}
              />
            )
          ) : insights.error ? (
            <InlineError
              title="Couldn't load the comparison with the platform"
              error={insights.error}
              onRetry={() => void insights.mutate()}
              retrying={insights.isValidating}
            />
          ) : (
            <SlotSkeleton label="Loading the comparison…" />
          ))}

          {/* The platform average in text, not only inside the arrows' hover titles: touch has no hover. */}
          {insights.data?.platform?.per100 != null && (
            <p className="text-sm text-muted">
              Platform average: {insights.data.platform.per100.toFixed(2)} interviews per 100 bids.
              {' '}An arrow marks a row above or below it.
            </p>
          )}

          <PerformanceTable
            rows={rows}
            totals={data.totals}
            platformPer100={insights.data?.platform?.per100}
            showOwner={allOwners}
            onOpenBidder={(id) => onOpenBidder(id, anchor)}
            onOpenProfile={onOpenProfile}
            renderStatus={renderStatus}
            renderActions={renderActions}
          />
        </div>
      )}
    </section>
  );
}
