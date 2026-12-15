/**
 * The Performance tab's rows: the owner's bidders and the owner's own profiles in ONE list, so they can be ranked
 * against each other (design 2026-12-15, §2). Pure — no sorting happens here, the table owns the order.
 *
 * The two kinds are not the same shape. A self profile has no rate, no approval workflow and no pay, so
 * `approvalRate`, `costPerInterview` and the actions menu are null for it; the table renders those cells as "—",
 * never as 0, which in an approval column would read as "approved nothing".
 */
import type { BidPerformance, BidPerformanceRow, SelfBidProfileRow } from '../api/endpoints';
// The .ts extension lets `node --test` load this module directly (as src/lib/reportWeek.ts does).
import { usd } from './money.ts';

export type PerfKind = 'bidder' | 'self';

export type PerfRow = {
  kind: PerfKind;
  /** Unique across both kinds: a bidder id, or `self:<accountId>`. */
  key: string;
  /** The Who cell's first line: the bidder, or "You" / the owner for a self row. */
  name: string;
  /** Its second line: the profile (and a bidder's rate), as the table has always shown it. */
  sub: string | null;
  /** The account to open from the name: a bidder's profile, or the own profile itself. */
  profileId: string | null;
  bids: number;
  hitRate: number | null;
  hitDays: number;
  weekdays: number;
  interviews: number | null;
  per100: number | null;
  change: number | null;
  /** Bidder-only money and review facts; null on a self row. */
  approvalRate: number | null;
  approved: number;
  reviewed: number;
  costPerInterview: number | null;
  lastBidAt: string | null;
  ownerName: string | null;
  /** The source bidder row, for status and the ⋯ menu; null on a self row, which has neither. */
  bidder: BidPerformanceRow | null;
};

/**
 * What a self row is called. A bidder row names the person on the first line and their profile under it, so an own
 * profile does the same: whose work it is, then the profile. Under All owners the table's Owner column already
 * carries the owner, so the profile moves up to the first line and nothing is repeated.
 */
function selfLines(profile: string, ownerName: string | null, isViewer: boolean, allOwners: boolean):
{ name: string; sub: string | null } {
  if (allOwners) return { name: profile, sub: null };
  return { name: isViewer ? 'You' : ownerName || 'Unknown owner', sub: profile };
}

function fromBidder(r: BidPerformanceRow): PerfRow {
  return {
    kind: 'bidder',
    key: r.id,
    name: r.name,
    sub: [r.profileName, r.rate != null ? `${usd(r.rate)}/bid` : null].filter(Boolean).join(' · ') || null,
    profileId: r.profileId,
    bids: r.total,
    hitRate: r.hitRate,
    hitDays: r.hitDays,
    weekdays: r.weekdays,
    interviews: r.interviews,
    per100: r.per100,
    change: r.change,
    approvalRate: r.approvalRate ?? null,
    approved: r.approved,
    reviewed: r.reviewed ?? 0,
    costPerInterview: r.costPerInterview ?? null,
    lastBidAt: r.lastBidAt,
    ownerName: r.ownerName,
    bidder: r,
  };
}

function fromSelf(p: SelfBidProfileRow, ownerName: string | null, isViewer: boolean, allOwners: boolean): PerfRow {
  return {
    kind: 'self',
    key: `self:${p.accountId}`,
    ...selfLines(p.name, ownerName, isViewer, allOwners),
    profileId: p.accountId,
    bids: p.total,
    hitRate: p.hitRate ?? null,
    hitDays: p.hitDays ?? 0,
    weekdays: p.weekdays ?? 0,
    interviews: p.interviews,
    per100: p.per100 ?? null,
    change: p.change ?? null,
    approvalRate: null,
    approved: 0,
    reviewed: 0,
    costPerInterview: null,
    lastBidAt: p.lastBidAt ?? null,
    ownerName,
    bidder: null,
  };
}

/**
 * `viewerId` is the signed-in user, so their own profiles read "You"; `allOwners` is the admin's every-owner view,
 * where the Owner column names the owner instead.
 */
export function perfRows(data: BidPerformance, viewerId: string | undefined, allOwners: boolean): PerfRow[] {
  const rows: PerfRow[] = (data.bidders ?? []).map(fromBidder);
  for (const owner of data.selfRows ?? []) {
    const isViewer = !!viewerId && owner.ownerId === viewerId;
    for (const p of owner.profiles ?? []) {
      rows.push(fromSelf(p, owner.ownerName || null, isViewer, allOwners));
    }
  }
  return rows;
}
