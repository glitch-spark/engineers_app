// The Pay tab: for each pay week of the shown period (newest first, as the server sends them), what each bidder is
// paid: approved bids × the rate. Summary only: there is nothing to mark paid here. A closed week is the figures the
// weekly report stored (what Slack got), so a later rate edit never changes it. A bidder's pending bids are not paid
// until reviewed: a warning under the line, with a Review button that opens the review over that bidder and pay week.
// "Copy pay summary" copies the week as text (lib/payCopy.ts).
import type * as api from '../../api/endpoints';
import { PAY_EMPTY, PAY_STATE, PAY_UNREADABLE, payPendingWarning, payWeekTitle } from '../../lib/bidsWords';
import { usd } from '../../lib/money';
import { notify } from '../../lib/notify';
import { EmptyState } from '../states';
import { ownerGroups, payCopyText } from '../../lib/payCopy';
import { timeInZone } from './weekDates';

function heading(week: api.PayWeekBlock, timezone: string): string {
  const state = week.state === 'open' ? PAY_STATE.open : week.source === 'report' ? PAY_STATE.closedReport : PAY_STATE.closedLive;
  return `${payWeekTitle(week.label)}, ${timeInZone(week.end, timezone)} · ${state}`;
}

// One bidder: the figures as cells, so a reader can compare a column down the week instead of parsing a sentence per
// line. The pending warning stays its own row under the bidder's, spanning the width.
function BidderRows({ b, onReview }: { b: api.PayBidderRow; onReview: () => void }) {
  const pending = b.error ? 0 : b.pending ?? 0;
  return (
    <>
      <tr className="border-t border-zinc-100 dark:border-zinc-800">
        <th scope="row" className="px-4 py-2 text-left font-medium text-strong">{b.name}</th>
        {b.error ? (
          <td className="px-3 py-2 text-right text-red-700 dark:text-red-400" colSpan={3}>{PAY_UNREADABLE}</td>
        ) : (
          <>
            <td className="px-3 py-2 text-right tabular-nums">{b.approved ?? 0}</td>
            <td className="px-3 py-2 text-right tabular-nums">{usd(b.rate ?? 0)}</td>
            <td className="px-3 py-2 text-right font-medium tabular-nums text-strong">{usd(b.pay ?? 0)}</td>
          </>
        )}
      </tr>
      {pending > 0 && (
        <tr>
          <td className="px-4 pb-2 text-sm text-amber-700 dark:text-amber-300" colSpan={4}>
            <span className="flex flex-wrap items-center gap-2">
              <span>{payPendingWarning(pending)}</span>
              <button
                type="button"
                className="btn-outline btn-sm"
                aria-label={`Review ${pending} pending bids of ${b.name}`}
                onClick={onReview}
              >
                Review
              </button>
            </span>
          </td>
        </tr>
      )}
    </>
  );
}

function PayHead({ approvedLabel }: { approvedLabel: string }) {
  return (
    <thead className="table-head">
      <tr>
        <th scope="col" className="px-4 py-2 text-left">Bidder</th>
        <th scope="col" className="px-3 py-2 text-right">{approvedLabel}</th>
        <th scope="col" className="px-3 py-2 text-right">Rate</th>
        <th scope="col" className="px-3 py-2 text-right">Pay</th>
      </tr>
    </thead>
  );
}

function WeekBlock({ week, timezone, allOwners, onReview }: {
  week: api.PayWeekBlock;
  timezone: string;
  allOwners: boolean;
  onReview: (weekEnd: string, bidderId: string) => void;
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payCopyText(week, { groupByOwner: allOwners }));
      notify.success('Pay summary copied');
    } catch (err) {
      notify.error(err, "Couldn't copy the pay summary");
    }
  };
  const row = (b: api.PayBidderRow) => <BidderRows key={b.bidderId} b={b} onReview={() => onReview(week.weekEnd, b.bidderId)} />;
  // Without review tracking the count is every bid, not the approved ones: the column says which it is.
  const approvedLabel = week.bidders.some((b) => b.pending !== null) ? 'Approved' : 'Bids';

  return (
    <section className="panel space-y-3 p-4" aria-label={payWeekTitle(week.label)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-strong">{heading(week, timezone)}</h3>
        {/* Nothing to copy for a week with no bidders. */}
        {week.bidders.length > 0 && (
          <button type="button" className="btn-outline btn-sm" onClick={() => void copy()}>Copy pay summary</button>
        )}
      </div>
      {week.bidders.length === 0 ? (
        <p className="text-sm text-muted">{PAY_EMPTY}</p>
      ) : (
        <div className="table-wrap overflow-x-auto" role="region" aria-label={`${payWeekTitle(week.label)} pay`} tabIndex={0}>
          <table className="w-full text-sm">
            <PayHead approvedLabel={approvedLabel} />
            {allOwners ? ownerGroups(week.bidders).map((g) => (
              <tbody key={g.ownerId}>
                <tr>
                  <th scope="colgroup" colSpan={4} className="px-4 pt-3 pb-1 text-left text-sm font-medium text-muted">
                    {g.ownerName ?? 'Unknown owner'}
                  </th>
                </tr>
                {g.bidders.map(row)}
              </tbody>
            )) : <tbody>{week.bidders.map(row)}</tbody>}
            <tfoot>
              <tr className="border-t border-zinc-200 font-medium text-strong dark:border-zinc-700">
                <th scope="row" className="px-4 py-2 text-left font-medium">Total</th>
                <td className="px-3 py-2" colSpan={2} />
                <td className="px-3 py-2 text-right tabular-nums" data-total>{usd(week.totals.pay)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {week.totals.errors > 0 && (
        <p className="px-4 text-xs text-muted">
          {week.totals.errors === 1 ? "1 bidder's count couldn't be read" : `${week.totals.errors} bidders' counts couldn't be read`}
          , so the total leaves them out.
        </p>
      )}
    </section>
  );
}

export default function PayTab({ data, allOwners, onReview }: {
  data: api.BidPay;
  /** All owners (admin): rows are grouped under the owners' names. */
  allOwners: boolean;
  /** The review overlay over one bidder's pending bids of that pay week (`weekEnd` is a day inside it). */
  onReview: (weekEnd: string, bidderId: string) => void;
}) {
  return (
    <section className="space-y-4" aria-label="Pay">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Pay = approved bids × the bidder&apos;s rate, per pay week.</p>
      </div>
      {data.weeks.length === 0 ? (
        <EmptyState title="No pay weeks in this range" description="Pick another range to see what each bidder is paid." />
      ) : data.weeks.map((w) => (
        <WeekBlock key={w.weekEnd} week={w} timezone={data.timezone} allOwners={allOwners} onReview={onReview} />
      ))}
    </section>
  );
}
