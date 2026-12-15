import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../api/endpoints';
import { BASE_URL } from '../api/client';
import { useAuth } from '../auth/useAuth';
import PageHeader from '../components/PageHeader';
import Tabs from '../components/Tabs';
import ActionMenu from '../components/ActionMenu';
import BidderActions from '../components/bidders/BidderActions';
import BidderView from '../components/bidders/BidderView';
import FocusReview, { type FocusScope } from '../components/bids/FocusReview';
import BidderFormModal from '../components/bidders/BidderFormModal';
import InviteDialog from '../components/bidders/InviteDialog';
import BiddersOverview from '../components/bidders/BiddersOverview';
import PerformanceTab from '../components/bidders/PerformanceTab';
import NeedsAttention from '../components/bidders/NeedsAttention';
import ToReviewBlock from '../components/bidders/ToReviewBlock';
import SelfBidsPanel, { type SelfScope } from '../components/bidders/SelfBidsPanel';
import MyBidsTab from '../components/bidders/MyBidsTab';
import PayTab from '../components/bidders/PayTab';
import { canManageBidders, isReviewedDataKey } from '../lib/bidderInsights';
import { bidderPerfRequest, isWholePayWeeks, shownWeeksOf, type ShownWeeks } from '../lib/bidderFilters';
import {
  ownerOptions as ownerOptionsFor, ownerScope, ownerSelectValue, pendingQuery, REVIEW_EXIT, reviewFromUrl, reviewPatch,
  reviewSwitchScope, reviewSwitchValue, sectionFromUrl, sectionPatch, type BidsSection, type ReviewScope, type ReviewSwitch,
} from '../lib/bidsUrl';
import { useReportClock } from '../lib/useReportClock';
import { useFirstTeamMember } from '../lib/useFirstTeamMember';
import { BiddersFilterBar, useBidderFilters } from '../components/bidders/biddersFilters';
import Button from '../components/Button';
import { EmptyState, ErrorState, InlineError, SlotSkeleton } from '../components/states';
import { SkeletonTable } from '../components/LoadingSpinner';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { ARCHIVE_CONFIRM, statusWords } from '../lib/bidsWords';
import { notify } from '../lib/notify';
import WeekNav from '../components/bidders/WeekNav';
import { dateInZone } from '../components/bidders/weekDates';

/** URL state. The list's filters (range, date, from, to, q, archived, owner) are the bar's, see lib/bidderFilters.ts
 * (the old `week` / `period` keys still open that period). The tab is `section` (absent = Bidders, `mine`; the old
 * `show=self` opens My bids and is rewritten), and `owner` is absent (an admin's first team member), `me`, a user id or `all`, see
 * lib/bidsUrl.ts; `lens` is the Bidders table's view (absent = Week, `performance`). The review overlay is mode=focus
 * with review / at / reviewBidder (lib/bidsUrl.ts; `bid` + `day` is the day panel's walk). The rest: week (a bidder's pay week), bidder, day, tab (history); `view` is from the old tabs. */
type Param =
  | 'week' | 'bidder' | 'day' | 'tab' | 'mode' | 'bid' | 'owner' | 'view'
  | 'section' | 'show' | 'q' | 'archived' | 'lens' | 'review' | 'at' | 'reviewBidder';

const TABS = [
  { key: 'bidders', label: 'Bidders' },
  { key: 'mine', label: 'My bids' },
  { key: 'performance', label: 'Performance' },
  { key: 'pay', label: 'Pay' },
];

function statusText(b: api.Bidder | undefined, status: string | undefined) {
  const known = status === 'active' || status === 'archived' ? status : 'invited';
  const { text, expired } = statusWords(known, b, Date.now());
  return expired ? <span className="text-red-700 dark:text-red-400">{text}</span> : text;
}

/** The list's first load: a table-shaped skeleton (sized like the rows it stands for), announced once. */
function ListSkeleton({ label }: { label: string }) {
  return (
    <div className="table-wrap p-4" aria-busy="true">
      <span role="status" className="sr-only">{label}</span>
      <SkeletonTable rows={4} />
    </div>
  );
}

export default function BiddersPage() {
  const [params, setParams] = useSearchParams();
  const week = params.get('week');
  const bidderId = params.get('bidder');
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const section: BidsSection = sectionFromUrl((k) => params.get(k));
  // The server's report clock: the list's periods mean nothing until it loads (the bidder view doesn't need it).
  const reportClock = useReportClock();
  // The Pay tab opens on Last pay week (the week being paid), the others on This pay week.
  const filterState = useBidderFilters(isAdmin, reportClock.clock, section === 'pay' ? 'last_pay_week' : undefined);
  const filters = filterState?.filters;
  const request = filterState?.request ?? null;
  // Admins open on the first team member's team (`owner` absent; their own when there is no team), `me` is their own,
  // `all` every owner (no ownerId); staff always see their own.
  const rawOwner = filters?.owner ?? '';
  const firstMember = useFirstTeamMember(isAdmin);
  // Owner-scoped requests wait for the signed-in user and, for an admin's default, the team lookup: without them the
  // default owner is unknown, and no ownerId would ask the server for every owner.
  const ready = !!user?.id && !(isAdmin && !rawOwner && firstMember.loading);
  const scope = ownerScope(rawOwner, isAdmin, user?.id, firstMember.id);
  const ownerId = scope.ownerId ?? '';
  const allOwners = scope.all;
  // Location is the My bids tab's (a tab change drops it).
  const location = section === 'mine' ? (filters?.loc ?? '') : '';
  const [selfScope, setSelfScope] = useState<SelfScope | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  const navigate = useNavigate();
  const [formOpen, setFormOpen] = useState(false);
  const [inviteShown, setInviteShown] = useState<{ name: string; invite: api.BidderInvite } | null>(null);

  // The review overlay was opened by a click on this page (a new history entry above its origin), not by a link or a
  // reload: Close then steps back to that origin instead of pushing a copy of it (Back would reopen the review).
  const openedInApp = useRef(false);
  const setParam = useCallback(
    (patch: Partial<Record<Param, string | null>>, opts?: { replace?: boolean }) => {
      if (patch.mode === 'focus' && !opts?.replace) openedInApp.current = true;
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }, opts);
    },
    [setParams],
  );

  // An old `show` link: `show=self` becomes section=mine, the others the Bidders tab (replaced, not a new entry).
  const oldShow = params.get('show');
  useEffect(() => {
    if (oldShow === null) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('show');
      if (oldShow === 'self' && !next.get('section')) next.set('section', 'mine');
      return next;
    }, { replace: true });
  }, [oldShow, setParams]);

  // A bidder view always finds its bidder, archived or not; the list itself is active bidders only.
  const includeArchived = !!bidderId;
  // The owner filter narrows the team table only, so a bidder link opens whatever the filter.
  const boardOwner = bidderId ? '' : ownerId;
  // The pay-week board feeds the single-bidder view only; the list is one /bids/performance request. Every period or
  // week change keeps the shown data on screen (dimmed) until the next arrives: `isLoading` with data = the kept one.
  const board = useSWR(bidderId ? (['bids-week', week, includeArchived, boardOwner] as const) : null, () =>
    api.bidsWeek({ week: week ?? undefined, includeArchived: includeArchived || undefined, ownerId: boardOwner || undefined }),
    { keepPreviousData: true },
  );
  // The list: one /bids/performance request for the bar's period (its label is the bar's too).
  const perf = useSWR(
    !bidderId && request && ready && section !== 'pay'
      ? (['bid-performance', request.period, request.date ?? '', request.to ?? '', request.weeks ?? 1, ownerId] as const)
      : null,
    () => api.getBidPerformance({ ...request!, includeArchived: false, ownerId: ownerId || undefined }),
    { keepPreviousData: true },
  );
  // The Pay tab: one /bids/pay request for the bar's period. Its key starts with `bid-pay`, which a review refreshes
  // (isReviewedDataKey).
  const pay = useSWR(
    !bidderId && request && ready && section === 'pay'
      ? (['bid-pay', request.period, request.date ?? '', request.to ?? '', request.weeks ?? 1, ownerId] as const)
      : null,
    () => api.getBidPay({ ...request!, ownerId: ownerId || undefined }),
    { keepPreviousData: true },
  );
  const users = useSWR(isAdmin ? (['users-lookup'] as const) : null, () => api.lookupUsers());
  const ownerOptions = useMemo(() => ownerOptionsFor(users.data?.users ?? [], user?.id), [users.data, user?.id]);
  // Full bidder records (own bidders) for the status details and the ⋯ menu; an admin's view of other owners'
  // bidders has none, so those rows get no management menu.
  const active = useSWR(['bidders', false] as const, () => api.listBidders(false));
  // Loaded for a bidder's page: an archived bidder's record is what offers Restore.
  const archived = useSWR(bidderId ? (['bidders', true] as const) : null, () => api.listBidders(true));
  const byId = useMemo(() => {
    const all = [...(active.data?.bidders ?? []), ...(archived.data?.bidders ?? [])];
    return Object.fromEntries(all.map((b) => [b._id, b])) as Record<string, api.Bidder>;
  }, [active.data, archived.data]);

  const { mutate: mutateKeys } = useSWRConfig();
  // A change to bidders (added, edited, archived, restored) or a review decision shows everywhere the counts do: the
  // list, the card, the banners, To review, the open day's and week's lists (one key list, isReviewedDataKey).
  const refresh = () => {
    board.mutate();
    active.mutate();
    archived.mutate();
    void mutateKeys(isReviewedDataKey);
  };

  // The banners: one owner's bidders (staff: their own; an admin: the picked owner), whatever the week or period.
  const alertsOn = ready && !bidderId && (!isAdmin || !!ownerId);
  const alerts = useSWR(
    alertsOn ? (['bid-alerts', ownerId] as const) : null,
    () => api.getBidAlerts({ ownerId: ownerId || undefined }),
    { revalidateOnFocus: false },
  );
  // The To review block: every pending bid of the owner's bidders, of any age (every owner's under All owners). It waits
  // for the user like every owner-scoped request.
  const backlog = useSWR(
    ready && !bidderId && section === 'bidders' ? (['bid-backlog', ownerId] as const) : null,
    () => api.getBidBacklog({ ownerId: ownerId || undefined }),
    { revalidateOnFocus: false },
  );
  // Archive from a Needs attention chip: the dialog stays open and busy until the archive answers (one request).
  const archiveSuggested = async (id: string, name: string) => {
    const archived = await confirm({
      title: ARCHIVE_CONFIRM.title,
      body: <p>{ARCHIVE_CONFIRM.body(name)}</p>,
      confirmLabel: ARCHIVE_CONFIRM.confirmLabel,
      tone: ARCHIVE_CONFIRM.tone,
      action: () => api.archiveBidder(id),
    });
    if (!archived) return;
    notify.success(`${name} archived`);
    refresh();
    void alerts.mutate();
    void mutateKeys((key) => Array.isArray(key) && (key[0] === 'bid-performance' || key[0] === 'bid-insights'));
  };

  const data = board.data;
  // The board on screen is the previous week's while the asked one loads.
  const boardStale = board.isLoading && !!data;
  const now = Date.now();
  const isCurrent = !!data && new Date(data.week.start).getTime() <= now && now < new Date(data.week.end).getTime();
  const weekKey = data ? dateInZone(data.week.end, data.week.timezone) : null;


  const row = bidderId ? data?.bidders.find((b) => b.id === bidderId) : undefined;

  // Review overlay, one way in and one way out. A bid of the day panel opens at that bid and walks the panel's list (all
  // bids of the day after a reload, when that list is gone). Every other entry (the To review block, a row's Pending
  // badge, the bidder page's tile, old `mode=focus` links) writes the review keys, and the overlay walks that server
  // queue. Close removes only the review keys, so it lands where the review was opened (the list never gets `bidder`).
  const [navIds, setNavIds] = useState<string[] | null>(null);
  const focusDay = params.get('day');
  const focusBid = params.get('bid');
  const clock = reportClock.clock;
  const target = reviewFromUrl((k) => params.get(k), clock?.today ?? '');
  // The list's review waits for the user, like every owner-scoped request, and is the bar's owner's. A bidder page's is
  // that bidder's, whoever owns it (Ruling 4), so it sends no owner. A dateless day review waits for the clock's today.
  const queue = target && (target.scope.kind !== 'day' || target.scope.day) && (bidderId || ready)
    ? pendingQuery(target, request, bidderId ? undefined : ownerId || undefined)
    : null;
  const focus: { scope: FocusScope; startAt?: string; ids?: string[]; set: 'pending' | 'all' } | null =
    params.get('mode') !== 'focus'
      ? null
      : focusBid && focusDay
        ? { scope: { day: focusDay }, startAt: focusBid, ids: navIds?.includes(focusBid) ? navIds : undefined, set: 'all' }
        : queue
          ? { scope: { queue }, set: 'pending' }
          : null;
  // Close (and Esc): back to the origin entry when opened here; a deep link's review is replaced by its origin.
  const exitFocus = () => {
    if (openedInApp.current) {
      openedInApp.current = false;
      navigate(-1);
    } else {
      setParam(REVIEW_EXIT, { replace: true });
    }
  };
  const openReview = (scope: ReviewScope, id?: string | null) => setParam(reviewPatch(scope, id));
  const scopeSwitch = target && clock && focus && 'queue' in focus.scope
    ? {
      value: reviewSwitchValue(target.scope, clock),
      onChange: (v: ReviewSwitch) => setParam(reviewPatch(reviewSwitchScope(v, clock), target.bidderId), { replace: true }),
    }
    : undefined;
  const reviewBid = (bidId: string, ids: string[]) => {
    setNavIds(ids);
    setParam({ mode: 'focus', bid: bidId, week: weekKey });
  };
  // Decisions in the overlay change the counts: reload them however it is left (Esc, its Close, the browser's Back).
  const wasFocus = useRef(false);
  const inFocus = !!focus;
  useEffect(() => {
    if (wasFocus.current && !inFocus) refresh();
    wasFocus.current = inFocus;
    // Left by Back or a link: a later Close of a review reached with Forward must not step back past it.
    if (params.get('mode') !== 'focus') openedInApp.current = false;
  });


  // My bids opens the read-only panel. It names the owner only when that isn't the viewer (an admin looking at another
  // owner's bids, alone or under All owners); the viewer's own bids are "Your own bids".
  const openMine = (s: SelfScope) => {
    const named = isAdmin && s.ownerId !== user?.id;
    setSelfScope(named ? s : { ...s, ownerName: undefined });
  };
  // An admin looking at someone else's team (not their own, not All owners).
  const otherOwner = isAdmin && !allOwners && !!ownerId && ownerId !== user?.id;

  const loading = <ListSkeleton label="Loading bids…" />;
  // A kept period's data while the next one loads: dimmed and busy, never replaced by a skeleton.
  const perfStale = perf.isLoading && !!perf.data;
  const payStale = pay.isLoading && !!pay.data;

  const myBids = !request ? (
    <div className="panel p-4 text-sm text-muted">Pick a valid date range to see your bids.</div>
  ) : perf.error ? (
    <ErrorState title="Couldn't load your bids" error={perf.error} onRetry={() => void perf.mutate()} retrying={perf.isValidating} />
  ) : !perf.data ? loading : (
    <div className="refresh-region" aria-busy={perfStale || undefined}>
      <MyBidsTab
        data={perf.data}
        allOwners={allOwners}
        location={location}
        onClearLocation={() => filterState?.patch({ loc: undefined })}
        onOpen={openMine}
      />
    </div>
  );

  // The report days the bar steps from: the pay weeks the server showed for the period.
  const barShown: ShownWeeks | undefined = section === 'pay'
    ? (pay.data ? { first: pay.data.first, last: pay.data.last } : undefined)
    : (perf.data && shownWeeksOf(perf.data)) || undefined;

  // Performance: the same /bids/performance result the Bidders tab uses, ranked with the owner's own profiles.
  const performanceTab = (
    <PerformanceTab
      request={request}
      data={request ? perf.data : undefined}
      refreshing={perfStale}
      error={request ? perf.error : undefined}
      retrying={perf.isValidating}
      onRetry={() => void perf.mutate()}
      ownerId={ownerId}
      allOwners={allOwners}
      onOpenBidder={(id, wk) => setParam({ bidder: id, week: wk, day: null, view: null, tab: null })}
      onOpenProfile={(accountId) => navigate(`/accounts/${accountId}`)}
      renderStatus={(row) => (row.bidder ? statusText(byId[row.bidder.id], row.bidder.bidderStatus ?? row.bidder.status) : null)}
      renderActions={(row) => (row.bidder && byId[row.bidder.id]
        ? <BidderActions bidder={byId[row.bidder.id]} onChanged={refresh} />
        : null)}
      empty={<EmptyState title="Nothing to measure in this period" description="No bids from your bidders or your own profiles yet." />}
    />
  );

  const payTab = !request ? (
    <div className="panel p-4 text-sm text-muted">Pick a valid date range to see pay.</div>
  ) : pay.error ? (
    <ErrorState title="Couldn't load pay" error={pay.error} onRetry={() => void pay.mutate()} retrying={pay.isValidating} />
  ) : !pay.data ? loading : (
    <div className="refresh-region" aria-busy={payStale || undefined}>
      <PayTab data={pay.data} allOwners={allOwners} onReview={(weekEnd, id) => openReview({ kind: 'week', at: weekEnd }, id)} />
    </div>
  );

  // Late blocks keep their place while they load (a one-line slot), so the bar and the table never jump under the
  // pointer when they arrive; a failed read says so with Retry instead of vanishing.
  const list = (
    <div className="space-y-5">
      {/* To review: the one place the backlog shows (all pending, any age), above the bar and the banners. A to-do,
          not an error: its failure is a status too. */}
      {section === 'bidders' && ready && (backlog.data ? (
        <ToReviewBlock backlog={backlog.data} allOwners={allOwners} onReview={openReview} />
      ) : backlog.error ? (
        <InlineError
          role="status"
          title="Couldn't load To review"
          error={backlog.error}
          onRetry={() => void backlog.mutate()}
          retrying={backlog.isValidating}
        />
      ) : (
        <SlotSkeleton label="Loading To review…" className="h-14" />
      ))}

      {filterState && filters ? (
        <BiddersFilterBar
          f={filterState}
          isAdmin={isAdmin}
          section={section}
          ownerOptions={ownerOptions}
          ownerValue={ownerSelectValue(filters.owner, user?.id, firstMember.id)}
          serverLabel={request ? (section === 'pay' ? pay.data : perf.data)?.label : undefined}
          failed={!!(section === 'pay' ? pay.error : perf.error)}
          shown={(request && barShown) || undefined}
          loading={!!request && (section === 'pay' ? payStale : perfStale)}
        />
      ) : null}

      {section === 'bidders' && alertsOn && (alerts.data ? (
        <NeedsAttention
          alerts={alerts.data}
          onOpenBidder={(id) => setParam({ bidder: id, week: null, day: null, view: null, tab: null })}
          onOpenProfile={(id) => navigate(`/accounts/${id}`)}
          onArchive={(id, name) => void archiveSuggested(id, name)}
          canArchive={canManageBidders({ isAdmin, ownerId, userId: user?.id })}
        />
      ) : alerts.error ? (
        <InlineError
          title="Couldn't load Needs attention"
          error={alerts.error}
          onRetry={() => void alerts.mutate()}
          retrying={alerts.isValidating}
        />
      ) : (
        <SlotSkeleton label="Loading Needs attention…" />
      ))}

      {reportClock.error && !filterState ? (
        <ErrorState title="Couldn't load the pay week" error={reportClock.error} onRetry={reportClock.retry} />
      ) : !filterState || !filters || !ready ? loading : section === 'mine' ? myBids : section === 'performance' ? performanceTab : section === 'pay' ? payTab : (
        <BiddersOverview
          wholePayWeeks={isWholePayWeeks(filters.range)}
          allOwners={allOwners}
          onOpenBidder={(id, wk, day) => setParam({ bidder: id, week: wk, day: day ?? null, view: null, tab: null })}
          // The row's own Pending: the shown period, filtered to the row (never `bidder`: Close returns to the list).
          onReview={(id) => openReview({ kind: 'range' }, id)}
          onOpenPay={() => setParam(sectionPatch('pay'))}
          renderStatus={(row) => statusText(byId[row.id], row.bidderStatus ?? row.status)}
          request={request}
          data={request ? perf.data : undefined}
          refreshing={perfStale}
          error={request ? perf.error : undefined}
          retrying={perf.isValidating}
          onRetry={() => void perf.mutate()}
          // /bidders lists only the viewer's own bidders, so other owners' rows get no menu.
          renderActions={(row) =>
            byId[row.id] ? (
              <BidderActions bidder={byId[row.id]} onChanged={refresh} />
            ) : null
          }
          empty={otherOwner ? (
            <EmptyState
              title="This owner has no active bidders."
              action={<Button variant="outline" onClick={() => filterState.patch({ owner: 'all' })}>Show all owners</Button>}
            />
          ) : (
            <EmptyState
              title="No bidders yet"
              description="Add a bidder, then send them the invite code and the Bid Track download."
              action={<Button icon={<Plus size={16} aria-hidden />} onClick={() => setFormOpen(true)}>New bidder</Button>}
            />
          )}
        />
      )}
    </div>
  );

  // A bidder's page: their pay week, whoever owns them (Ruling 4). The header (← Bidders, the actions, the week nav)
  // is the view's; while the board loads or fails, a bare ← Bidders (and the week nav, once a week is known) stays.
  // ← Bidders drops the browsed `week` too, so it doesn't leak into the list's period (F24).
  const backToList = () => setParam({ bidder: null, day: null, tab: null, week: null });
  const shownWeek = data && data.week.days.length > 0
    ? { first: data.week.days[0].day, last: data.week.days[data.week.days.length - 1].day }
    : null;
  const changeWeek = (w: string | null) => setParam({ week: w, day: null });
  const bareHeader = (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-outline btn-sm" onClick={backToList}>
        <ArrowLeft size={14} aria-hidden /> Bidders
      </button>
      {shownWeek && data && (
        <WeekNav shown={shownWeek} label={data.week.label} isCurrent={isCurrent} onChange={changeWeek} loading={boardStale} />
      )}
    </div>
  );
  // The performance line's period: the list's month or range, else Last month; it needs the server's clock. Without it
  // (loading or failed) the page still shows, minus that line.
  const perfRequest = filterState && filters && clock ? bidderPerfRequest(filters, clock).request : null;
  // A week step keeps the view (and its week navigator, so a focused arrow keeps focus) on screen until the next week
  // is in; only a first load shows the skeleton.
  const bidderPage = board.error ? (
    <div className="space-y-5">
      {bareHeader}
      <ErrorState title="Couldn't load the week" error={board.error} onRetry={() => void board.mutate()} retrying={board.isValidating} />
    </div>
  ) : !data || (boardStale && !row) ? (
    <div className="space-y-5">
      {bareHeader}
      <div className="space-y-3" aria-busy="true">
        <span role="status" className="sr-only">Loading the week…</span>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-24 animate-pulse" />)}
        </div>
        <div className="panel space-y-2 p-4" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => <div key={i} className="skeleton h-8 w-full animate-pulse" />)}
        </div>
      </div>
    </div>
  ) : row && weekKey && shownWeek ? (
    <BidderView
      row={row}
      board={data}
      weekKey={weekKey}
      bidder={byId[row.id]}
      day={params.get('day')}
      reviewing={!!focus}
      tab={params.get('tab')}
      isCurrent={isCurrent}
      perfRequest={perfRequest}
      week={{ shown: shownWeek, label: data.week.label, isCurrent, onChange: changeWeek, loading: boardStale }}
      onBack={backToList}
      onParam={(patch) => setParam({ week: weekKey, ...patch })}
      onReview={reviewBid}
      onChanged={refresh}
    />
  ) : (
    <div className="space-y-5">
      {bareHeader}
      <EmptyState title="Bidder not found." description="It may have been removed, or it isn't one you can see." />
    </div>
  );

  return (
    <div className="space-y-5">
      {focus && (
        <FocusReview
          key={`${JSON.stringify(focus.scope)}${focus.startAt ?? ''}`}
          scope={focus.scope}
          bidderId={bidderId ?? undefined}
          startAt={focus.startAt}
          ids={focus.ids}
          set={focus.set}
          onExit={exitFocus}
          scopeSwitch={scopeSwitch}
        />
      )}
      {/* On a bidder's page the title (and the tab's) is the bidder's name; its header has the actions. */}
      <PageHeader
        title={bidderId ? row?.name ?? 'Bids' : 'Bids'}
        action={bidderId ? undefined : (
          <div className="flex items-center gap-2">
            <Button icon={<Plus size={16} aria-hidden />} onClick={() => setFormOpen(true)}>New bidder</Button>
            {/* The Bid Track package the server ships (always the latest). */}
            <ActionMenu
              label="More actions"
              items={[{ label: 'Download Bid Track', onSelect: () => window.location.assign(`${BASE_URL}/ext/download`) }]}
            />
          </div>
        )}
      />

      {bidderId ? bidderPage : (
        <Tabs tabs={TABS} value={section} onChange={(k) => setParam(sectionPatch(k as BidsSection))} ariaLabel="Bids sections">
          {list}
        </Tabs>
      )}

      <SelfBidsPanel scope={selfScope} onClose={() => setSelfScope(null)} />

      {confirmDialog}

      <BidderFormModal
        open={formOpen}
        bidder={null}
        onClose={() => setFormOpen(false)}
        onSaved={(invite, saved) => {
          setFormOpen(false);
          if (invite) setInviteShown({ name: saved.name, invite });
          refresh();
        }}
      />

      <InviteDialog
        open={!!inviteShown}
        bidderName={inviteShown?.name ?? ''}
        invite={inviteShown?.invite ?? null}
        onClose={() => setInviteShown(null)}
      />
    </div>
  );
}
