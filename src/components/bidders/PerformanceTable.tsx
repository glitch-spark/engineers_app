// The Performance tab's table (design 2026-12-15, §4): the owner's bidders and the owner's own profiles in ONE
// ranked list, so "am I doing better than the people I pay?" is answerable at a glance. Bids with the change from the
// period before, Days at 50+, Interviews per 100 bids, Approval, Cost per interview, Last bid.
//
// A self profile has no rate, no approval workflow and no pay: those cells read "—", never 0, and a self row carries
// no ⋯ menu. The Total's Approval and Cost stay bidder-only and say so in text, so the total never implies the
// owner's unpaid applies were approved or cost anything.
import { useState, type ReactNode } from 'react';
import { fmtCount } from '../../lib/profileMetrics';
import { usd } from '../../lib/money';
import { relativeTime } from '../../lib/bidsWords';
import type { PerfRow } from '../../lib/perfRows';
import { Arrow } from '../insights/compareParts';
import { SortHead, STICKY_EDGE, STICKY_NAME, sortByName, sortRows, type SortState } from './BiddersWeekTable';

const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 100)}%`);

/** A cell with no meaning for this row (a self profile's approval, cost or pay) — not a zero. */
function NotApplicable() {
  return <span className="text-muted" aria-label="not applicable">—</span>;
}

function Change({ value }: { value: number | null }) {
  if (value == null) return null;
  const n = Math.round(Math.abs(value) * 100);
  if (value > 0 && n > 0) return <div className="text-micro text-emerald-700 dark:text-emerald-300">↑ {n}%</div>;
  if (value < 0 && n > 0) return <div className="text-micro text-red-700 dark:text-red-300">↓ {n}%</div>;
  return null;
}

/** Start of the previous weekday (Monday looks back to Friday); a last bid before it is stale. */
function staleBefore(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  do d.setDate(d.getDate() - 1); while (d.getDay() === 0 || d.getDay() === 6);
  return d.getTime();
}

type SortKey = 'name' | 'bids' | 'hitRate' | 'interviews' | 'approvalRate' | 'costPerInterview' | 'lastBidAt';

function sortValue(r: PerfRow, key: SortKey): number | null {
  if (key === 'bids') return r.bids;
  if (key === 'lastBidAt') return r.lastBidAt ? new Date(r.lastBidAt).getTime() : null;
  if (key === 'name') return null;
  return r[key];
}

export type PerfTotals = {
  total: number;
  interviews: number | null;
  hitRate: number | null;
  per100: number | null;
  /** Optional on an older server, which did not send them. */
  approvalRate?: number | null;
  costPerInterview?: number | null;
};

type Props = {
  rows: PerfRow[];
  /** The period's totals, as the server sends them: bidder money and review facts, plus the bids both kinds share. */
  totals: PerfTotals;
  platformPer100: number | null | undefined;
  /** All owners (admin): an Owner column after Who. */
  showOwner: boolean;
  onOpenBidder: (id: string) => void;
  onOpenProfile: (accountId: string) => void;
  renderStatus: (row: PerfRow) => ReactNode;
  renderActions: (row: PerfRow) => ReactNode;
};

/** The Who cell: who did the work, the profile under it, then the status. Same shape for both kinds of row. */
function WhoCell({ r, onOpen, status }: { r: PerfRow; onOpen: () => void; status: ReactNode }) {
  return (
    <th scope="row" className={`px-4 py-2 text-left font-normal ${STICKY_NAME}`}>
      <button type="button" className="font-medium text-strong hover:underline" onClick={onOpen}>
        {r.name}
      </button>
      {r.sub && <div className="text-micro text-muted whitespace-nowrap">{r.sub}</div>}
      {status != null && <div className="text-micro">{status}</div>}
    </th>
  );
}

export default function PerformanceTable({
  rows, totals, platformPer100, showOwner, onOpenBidder, onOpenProfile, renderStatus, renderActions,
}: Props) {
  const [sort, setSort] = useState<SortState<SortKey>>(null);
  const shown = sort?.key === 'name' ? sortByName(rows, sort.dir) : sortRows(rows, sort, sortValue);
  // A lower cost is better and names read A→Z: those start ascending.
  const onSort = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' }
      : { key, dir: key === 'costPerInterview' || key === 'name' ? 'asc' : 'desc' }));
  const now = Date.now();
  const stale = staleBefore(new Date(now));
  const hasSelf = rows.some((r) => r.kind === 'self');

  return (
    // Up to nine columns: on a phone this scrolls sideways, so it is a region a keyboard can reach and scroll.
    <div className="table-wrap overflow-x-auto" role="region" aria-label="Performance table" tabIndex={0}>
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>
            <SortHead k="name" sort={sort} onSort={onSort} className={`px-4 text-left ${STICKY_EDGE}`}>Who</SortHead>
            {showOwner && <th scope="col" className="px-3 py-2.5 text-left">Owner</th>}
            <SortHead k="bids" sort={sort} onSort={onSort}>Bids</SortHead>
            <SortHead k="hitRate" sort={sort} onSort={onSort}>Days at 50+</SortHead>
            <SortHead k="interviews" sort={sort} onSort={onSort}>Interviews</SortHead>
            <SortHead k="approvalRate" sort={sort} onSort={onSort}>Approval</SortHead>
            <SortHead k="costPerInterview" sort={sort} onSort={onSort}>Cost per interview</SortHead>
            <SortHead k="lastBidAt" sort={sort} onSort={onSort}>Last bid</SortHead>
            <th scope="col" className="w-10 px-2 py-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {shown.map((r) => {
            const isStale = r.lastBidAt != null && new Date(r.lastBidAt).getTime() < stale;
            const archived = r.bidder?.bidderStatus === 'archived' || r.bidder?.status === 'archived';
            return (
              <tr key={r.key} className={`table-row border-t border-zinc-100 dark:border-zinc-800 ${archived ? 'opacity-60' : ''}`}>
                <WhoCell
                  r={r}
                  onOpen={() => (r.kind === 'self' ? r.profileId && onOpenProfile(r.profileId) : onOpenBidder(r.key))}
                  status={r.kind === 'bidder' ? renderStatus(r) : null}
                />
                {showOwner && <td className="px-3 py-2 text-left whitespace-nowrap">{r.ownerName ?? '—'}</td>}
                <td className="px-3 py-2 text-right">
                  <div className="font-medium text-strong">{fmtCount(r.bids)}</div>
                  <Change value={r.change} />
                </td>
                <td className="px-3 py-2 text-right">
                  <div>{pct(r.hitRate)}</div>
                  {r.weekdays > 0 && <div className="whitespace-nowrap text-micro text-muted">{r.hitDays} of {r.weekdays}</div>}
                </td>
                <td className="px-3 py-2 text-right">
                  <div>{r.interviews == null ? '—' : fmtCount(r.interviews)}</div>
                  {r.per100 != null && (
                    <div className="whitespace-nowrap text-micro text-muted">
                      {r.per100.toFixed(2)} per 100
                      {platformPer100 != null && r.per100 !== platformPer100 && (
                        <Arrow dir={r.per100 > platformPer100 ? 'up' : 'down'}
                          title={`${r.per100.toFixed(2)} per 100 bids · platform average ${platformPer100.toFixed(2)}`} />
                      )}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  {r.approvalRate == null ? <NotApplicable /> : (
                    <>
                      <div>{pct(r.approvalRate)}</div>
                      <div className="whitespace-nowrap text-micro text-muted">{fmtCount(r.approved)} of {fmtCount(r.reviewed)}</div>
                    </>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  {r.costPerInterview == null ? <NotApplicable /> : usd(r.costPerInterview)}
                </td>
                <td className={`px-3 py-2 text-right whitespace-nowrap ${isStale ? 'text-amber-700 dark:text-amber-300' : ''}`}>
                  {r.lastBidAt ? relativeTime(r.lastBidAt, now) : <span className="text-muted">—</span>}
                  {/* Not by colour alone: a stale last bid says so. */}
                  {isStale && <span className="sr-only">, stale</span>}
                </td>
                <td className="px-2 py-2">{r.kind === 'bidder' ? renderActions(r) : null}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="tabular-nums">
          <tr className="border-t border-zinc-200 bg-zinc-50/70 font-medium text-strong dark:border-zinc-700 dark:bg-zinc-900/40">
            <th scope="row" className={`px-4 py-2 text-left ${STICKY_EDGE}`}>
              {hasSelf ? 'Total · bidders + your profiles' : 'Total'}
            </th>
            {showOwner && <td />}
            <td className="px-3 py-2 text-right">{fmtCount(totals.total)}</td>
            <td className="px-3 py-2 text-right">{pct(totals.hitRate)}</td>
            <td className="px-3 py-2 text-right">
              <div>{fmtCount(totals.interviews ?? 0)}</div>
              {totals.per100 != null && <div className="whitespace-nowrap text-micro font-normal text-muted">{totals.per100.toFixed(2)} per 100</div>}
            </td>
            <td className="px-3 py-2 text-right">
              <div>{pct(totals.approvalRate)}</div>
              {hasSelf && <div className="text-micro font-normal text-muted">bidders only</div>}
            </td>
            <td className="px-3 py-2 text-right">
              <div>{totals.costPerInterview == null ? '—' : usd(totals.costPerInterview)}</div>
              {hasSelf && <div className="text-micro font-normal text-muted">bidders only</div>}
            </td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
