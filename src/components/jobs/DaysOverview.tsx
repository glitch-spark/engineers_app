import useSWR from 'swr';
import { Link } from 'react-router-dom';
import { listJobDays, type JobDay } from '../../api/endpoints';
import Button from '../Button';
import { EmptyState, ErrorState, TableStateRow } from '../states';
import { formatDate } from '../../lib/dates';
import { teamDay } from '../../lib/jobScraperFilters';

const HEADERS = ['Day', 'Scraped', 'To review', 'Approved', 'To tailor', 'To prepare', 'To apply', 'Applied', 'Skipped', ''];
const n = (x: number) => x.toLocaleString('en-US');

/** `/jobs`: one row per scraped day, a row (its stretched day link) opens that day's pipeline; the middle steps are this user's profiles, To review and Skipped are the whole team's. */
export default function DaysOverview({ onOpen }: { onOpen: (day: string) => void }) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(['jobs-days'], () => listJobDays(30));
  if (error && !data) {
    return <ErrorState title="Couldn't load the days" error={error} onRetry={() => void mutate()} retrying={isValidating} />;
  }
  if (data && !data.length) {
    return (
      <EmptyState title="No days yet" description="Jobs appear here once a scrape runs. Jobs added by hand are on today's pipeline."
        action={<Button variant="outline" size="sm" onClick={() => onOpen(teamDay())}>Open today</Button>} />
    );
  }
  const num = 'px-3 py-2 text-right tabular-nums';
  const row = (d: JobDay) => {
    const to = `/jobs?day=${d.day}`;
    return (
      // The day link is stretched over the row by its ::after: the whole row opens the day, with one real link.
      <tr key={d.day} className="table-row relative cursor-pointer">
        <td className="whitespace-nowrap px-3 py-2">
          <Link className="link font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400" to={to}>
            <time dateTime={d.day}>{formatDate(d.day)}</time>
          </Link>
        </td>
        <td className={num}>{n(d.newJobs)}</td>
        <td className={`${num} ${d.toReview > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}`}>{n(d.toReview)}</td>
        {/* approvals waiting for a review lead's check (the Approved step) */}
        <td className={num}>{n(d.proposed ?? 0)}</td>
        <td className={num}>{n(d.mine.ready)}</td>
        <td className={num}>{n(d.mine.tailored)}</td>
        <td className={num}>{n(d.mine.ready_to_apply ?? 0)}</td>
        <td className={num}>{n(d.mine.applied)}</td>
        <td className={num}>{n(d.skipped)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right">
          <span aria-hidden className={`${d.toReview > 0 ? 'btn' : 'btn-outline'} btn-sm pointer-events-none`}>Open</span> {/* the day link, stretched over the row, opens it; one tab stop */}
        </td>
      </tr>
    );
  };
  return (
    <div className="table-wrap">
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>{HEADERS.map((h, i) => <th key={h || 'open'} className={`whitespace-nowrap px-3 py-2 font-medium ${i > 0 ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="row-divider">
          {isLoading && !data ? <TableStateRow colSpan={HEADERS.length} loading skeletonRows={5} /> : (data ?? []).map(row)}
        </tbody>
      </table>
    </div>
  );
}
