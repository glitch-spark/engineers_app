// The My bids tab: the owner's own bids recorded by Bid Track, one row per profile over the period's time columns,
// then a Total row (with All owners: one block per owner). A day cell or a pay-week cell opens that profile's bids in
// the read-only panel; a profile name opens its pay week, but only when a single pay week is shown (the read-only
// listing takes a day or a pay week, not a month).
import type { BidPerformance, SelfBidRow } from '../../api/endpoints';
import { BASE_URL } from '../../api/client';
import { locationLabel, selfRowsAtLocation, type BidderLocation } from '../../lib/bidderFilters';
import { timeColumns, type TimeColumn } from '../../lib/bidderPage';
import { fmtCount } from '../../lib/profileMetrics';
import Button from '../Button';
import { EmptyState } from '../states';
import type { SelfScope } from './SelfBidsPanel';

const colName = (c: TimeColumn) => [c.label, c.sub].filter(Boolean).join(' ');

function OwnerBlock({ row, cols, weekStart, heading, onOpen }: {
  row: SelfBidRow;
  cols: TimeColumn[];
  /** The shown pay week's first report day; null in a month or range. */
  weekStart: string | null;
  heading: boolean;
  onOpen: (scope: SelfScope) => void;
}) {
  const owner = { ownerId: row.ownerId, ownerName: row.ownerName };
  const cells = (counts: number[], who: string, profile?: { accountId: string; profileName: string }) =>
    cols.map((c, i) => {
      const n = counts[i] ?? 0;
      const target = c.day ? { day: c.day } : c.end ? { week: c.end } : null;
      return (
        <td key={c.key} className="px-1 py-1.5 text-center tabular-nums">
          {c.isFuture ? <span className="text-muted">–</span> : profile && target && n > 0 ? (
            <button type="button" className="w-full rounded-md px-1 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-ring"
              aria-label={`${who}, ${colName(c)}: ${n} bids`}
              onClick={() => onOpen({ ...owner, ...profile, ...target })}>
              {fmtCount(n)}
            </button>
          ) : fmtCount(n)}
        </td>
      );
    });

  return (
    <section className="space-y-2">
      {heading && <h3 className="text-sm font-semibold text-strong">{row.ownerName}</h3>}
      <div className="table-wrap">
        <table className="w-full text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className="px-4 py-2 text-left">Profile</th>
              {cols.map((c) => (
                <th key={c.key} scope="col" title={c.title} className="px-1 py-2 text-center font-medium">
                  {c.label}
                  {c.sub && <span className="block text-micro font-normal text-muted">{c.sub}</span>}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-right">Total</th>
              <th scope="col" className="px-3 py-2 text-right">Interviews</th>
            </tr>
          </thead>
          <tbody>
            {(row.profiles ?? []).map((p) => {
              const profile = { accountId: p.accountId, profileName: p.name };
              return (
                <tr key={p.accountId} className="table-row border-t border-zinc-100 dark:border-zinc-800">
                  <th scope="row" className="px-4 py-2 text-left font-normal">
                    {weekStart ? (
                      <button type="button" className="font-medium text-strong hover:underline focus-ring"
                        onClick={() => onOpen({ ...owner, ...profile, week: weekStart })}>
                        {p.name}
                      </button>
                    ) : <span className="font-medium text-strong">{p.name}</span>}
                  </th>
                  {cells(p.weekly, p.name, profile)}
                  <td className="px-3 py-2 text-right tabular-nums">{fmtCount(p.total)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtCount(p.interviews)}</td>
                </tr>
              );
            })}
            <tr className="border-t border-zinc-200 font-medium text-strong dark:border-zinc-700">
              <th scope="row" className="px-4 py-2 text-left font-medium">Total</th>
              {cells(row.weekly, 'Total')}
              <td className="px-3 py-2 text-right tabular-nums">{fmtCount(row.total)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtCount(row.interviews)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function MyBidsTab({ data, allOwners, location = '', onClearLocation, onOpen }: {
  data: BidPerformance;
  allOwners: boolean;
  /** The bar's Location: a profile region, or '' for every location. */
  location?: string;
  onClearLocation?: () => void;
  onOpen: (scope: SelfScope) => void;
}) {
  const cols = timeColumns(data);
  const weekStart = data.payWeek?.days[0]?.day ?? null;
  const all = (data.selfRows ?? []).filter((r) => r.total > 0 || (r.profiles ?? []).length > 0);
  const rows = selfRowsAtLocation(all, location);
  // Bids exist in the period, but none at the chosen location: say so and offer the way back, never the
  // "no own bids" empty state, which would read as "you have not bid" when the filter is what hid them.
  const locationMiss = rows.length === 0 && all.length > 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Your own bids from Bid Track · {data.label}</p>
      {locationMiss ? (
        <EmptyState
          title={`No own bids in ${locationLabel(location as BidderLocation)} in this period`}
          description="Only profiles with this location are counted here."
          action={onClearLocation ? (
            <Button variant="outline" onClick={onClearLocation}>Show all locations</Button>
          ) : undefined}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No own bids in this period"
          description="Jobs you apply to with Bid Track signed in as yourself show up here."
          action={<a className="btn-outline" href={`${BASE_URL}/ext/download`}>Download Bid Track</a>}
        />
      ) : (
        <>
          {rows.map((r) => (
            <OwnerBlock key={r.ownerId} row={r} cols={cols} weekStart={weekStart} heading={allOwners} onOpen={onOpen} />
          ))}
          {/* Without a single pay week the profile names are plain text, because the read-only listing takes a day or
              a pay week, not a month. Say why, so an inert name does not read as a bug. */}
          {!weekStart && (
            <p className="text-micro text-muted">Pick a single pay week to open a profile’s bids.</p>
          )}
        </>
      )}
    </div>
  );
}
