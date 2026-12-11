// The Bidders tab body (spec 2026-11-16-bidders-page-redesign-design.md, "Bidders tab table"): the View switch
// (Week, the default, or Performance; `lens` in the URL) beside the click help, then that view's table. The Week view
// shows Pay only for whole pay weeks; the Performance view carries the comparison card, folded to one line. The period
// and the search are the page's filter bar; the performance request is the page's too (its label is the bar's), so this
// gets the result.
import { useState, type ReactNode } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { BidPerformance, BidPerformanceRow } from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { matchesBidderSearch, type BidderPeriodRequest } from '../../lib/bidderFilters';
import { cardOpen } from '../../lib/bidderPage';
import type { BidsLens } from '../../lib/bidsUrl';
import Button from '../Button';
import Segmented from '../Segmented';
import { SkeletonTable } from '../LoadingSpinner';
import { EmptyState, ErrorState, InlineError, SlotSkeleton } from '../states';
import BiddersBand from './BiddersBand';
import BiddersPerformanceTable from './BiddersPerformanceTable';
import BiddersWeekTable from './BiddersWeekTable';
import { PAY_POINTER } from '../../lib/bidsWords';
import { useDataFor } from '../../lib/useDataFor';

const CARD_KEY = 'bidders.card.open';

const LENS_OPTIONS: { value: BidsLens; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'performance', label: 'Performance' },
];

type Props = {
  /** The table's view (`lens`) and its switch. */
  lens: BidsLens;
  onLensChange: (lens: BidsLens) => void;
  /** The range is whole pay weeks (isWholePayWeeks): only then does the Week view show Pay. */
  wholePayWeeks: boolean;
  /** The owner whose team this is ('' = every owner, or staff's own: the server decides). */
  ownerId: string;
  /** All owners (admin): the table gets an Owner column. */
  allOwners: boolean;
  /** Open a bidder at a day of `week` (a report day inside the pay week or period end). */
  onOpenBidder: (id: string, week: string, day?: string) => void;
  /** The review overlay over one bidder's pending bids of the shown period (the page's range review). */
  onReview: (bidderId: string) => void;
  /** Open the Pay tab (the range is kept: a month opens its pay weeks). */
  onOpenPay: () => void;
  renderStatus: (row: BidPerformanceRow) => ReactNode;
  renderActions: (row: BidPerformanceRow) => ReactNode;
  empty: ReactNode;
  /** The period the bar asks for (null while a Custom range is incomplete or invalid), and its performance result. */
  request: BidderPeriodRequest | null;
  data: BidPerformance | undefined;
  /** `data` is the last period's, kept on screen (dimmed, busy) while the asked one loads. */
  refreshing?: boolean;
  error: unknown;
  /** Retry is running. */
  retrying?: boolean;
  onRetry: () => void;
  /** The bar's search: narrows the table (not the totals) to bidders whose name or profile contains it. */
  search: string;
  onClearSearch: () => void;
};

export default function BiddersOverview({
  lens, onLensChange, wholePayWeeks, ownerId, allOwners, onOpenBidder, onReview, onOpenPay, renderStatus, renderActions, empty, request, data,
  refreshing = false, error, retrying = false, onRetry, search, onClearSearch,
}: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [open, setOpen] = useState(() => {
    try {
      return cardOpen(localStorage.getItem(CARD_KEY));
    } catch {
      return false;
    }
  });
  const toggleCard = () => {
    setOpen((v) => {
      try {
        localStorage.setItem(CARD_KEY, v ? 'closed' : 'open');
      } catch {
        /* the card just won't remember */
      }
      return !v;
    });
  };
  // The card and the platform's per-100 (Performance view only): this owner's bidders vs the platform over the same
  // period (its own request: the table never waits).
  const insightsKey =
    lens !== 'performance' || !request || (isAdmin && !ownerId)
      ? null
      : (['bid-insights', request.period, request.date ?? '', request.to ?? '', request.weeks ?? 1, ownerId] as const);
  const insights = useSWR(
    insightsKey,
    () => api.getBidInsights({ ...request!, ownerId: ownerId || undefined }),
    // A period change keeps the band (folded or open) in place until the next one is in.
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  // After a failed period / owner change SWR still holds the previous one's numbers: not this period's answer.
  const insightsCurrent = useDataFor(insightsKey, insights.data);
  // A day inside the shown period: the pay week's first report day (week mode), else the period's end.
  const anchor = data ? (data.payWeek?.days[0]?.day ?? data.end) : '';
  const shown = data ? data.bidders.filter((b) => matchesBidderSearch(b, search)) : [];
  const searchMiss = !!data && !!search.trim() && shown.length === 0;
  const insightsOn = lens === 'performance' && !!request && !(isAdmin && !ownerId);

  return (
    <section className="space-y-4" aria-label="Bidders">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="View" value={lens} options={LENS_OPTIONS} onChange={onLensChange} />
      </div>
      {!request ? (
        <div className="panel p-4 text-sm text-muted">Pick a valid date range to see bidders.</div>
      ) : error ? (
        <ErrorState title="Couldn't load bidders" error={error} onRetry={onRetry} retrying={retrying} />
      ) : !data ? (
        <div className="table-wrap p-4" aria-busy="true">
          <span role="status" className="sr-only">Loading bidders…</span>
          <SkeletonTable rows={5} />
        </div>
      ) : data.bidders.length === 0 ? (
        empty
      ) : (
        <div className="refresh-region space-y-4" aria-busy={refreshing || undefined}>
          {/* The comparison band keeps its one-line place while it loads, so the table below doesn't jump. */}
          {insightsOn && (insights.data && insightsCurrent ? (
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

          {lens === 'week' && !wholePayWeeks && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted">{PAY_POINTER}</p>
              <button type="button" className="btn-outline btn-sm" onClick={onOpenPay}>Open Pay tab</button>
            </div>
          )}

          {data.recordsStart && data.recordsStart.slice(0, 10) > data.start.slice(0, 10) && !data.payWeek && (
            <p className="text-xs text-muted">
              Bids before {data.recordsStart.slice(0, 10)} were counted from screenshot folders and aren&apos;t included.
            </p>
          )}

          {searchMiss ? (
            <EmptyState
              title={`No bidders match “${search.trim()}”.`}
              action={<Button variant="outline" onClick={onClearSearch}>Clear search</Button>}
            />
          ) : (
            lens === 'performance' ? (
              <BiddersPerformanceTable
                data={data}
                rows={shown}
                platformPer100={insights.data?.platform?.per100}
                showOwner={allOwners}
                onOpenBidder={(id) => onOpenBidder(id, anchor)}
                renderStatus={renderStatus}
                renderActions={renderActions}
              />
            ) : (
              <BiddersWeekTable
                data={data}
                rows={shown}
                showOwner={allOwners}
                showPay={wholePayWeeks}
                onOpenBidder={(id, day) => onOpenBidder(id, day ?? anchor, day)}
                onReview={onReview}
                renderStatus={renderStatus}
                renderActions={renderActions}
              />
            )
          )}
        </div>
      )}
    </section>
  );
}
