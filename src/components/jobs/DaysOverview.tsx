import useSWR from 'swr';
import { Link } from 'react-router-dom';
import { listJobDays, type JobDay } from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';

const HEADERS = ['Day', 'Scraped', 'To review', 'To tailor', 'To prepare', 'To apply', 'Applied', 'Skipped', ''];
const n = (x: number) => x.toLocaleString('en-US');

/** `/jobs`: one row per scraped day, a row opens that day's pipeline; the middle steps are this user's profiles, To review and Skipped are the whole team's. */
export default function DaysOverview({ onOpen }: { onOpen: (day: string) => void }) {
  const { data, error, isLoading } = useSWR(['jobs-days'], () => listJobDays(30));
  if (error && !data) return <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load days: {error instanceof Error ? error.message : String(error)}</p>;
  if (isLoading && !data) return <LoadingSpinner className="p-6" text="Loading..." />;
  const row = (d: JobDay) => {
    const to = `/jobs?day=${d.day}`;
    return (
      <tr key={d.day} className="cursor-pointer hover:bg-black/5 dark:hover:bg-white/5" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) onOpen(d.day); }}>
        <td className="px-3 py-2 whitespace-nowrap"><Link className="link font-semibold" to={to}>{d.day}</Link></td>
        <td className="px-3 py-2">{n(d.newJobs)}</td>
        <td className={`px-3 py-2 ${d.toReview > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}`}>{n(d.toReview)}</td>
        <td className="px-3 py-2">{n(d.mine.ready)}</td>
        <td className="px-3 py-2">{n(d.mine.tailored)}</td>
        <td className="px-3 py-2">{n(d.mine.ready_to_apply ?? 0)}</td>
        <td className="px-3 py-2">{n(d.mine.applied)}</td>
        <td className="px-3 py-2">{n(d.skipped)}</td>
        <td className="px-3 py-2 whitespace-nowrap">
          <span aria-hidden className={`btn-sm ${d.toReview > 0 ? 'btn' : 'btn-outline'} pointer-events-none`}>Open</span> {/* the row and the day link open it; one tab stop */}
        </td>
      </tr>
    );
  };
  return (
    <div className="table-wrap">
      <table className="min-w-full text-sm">
        <thead className="table-head">
          <tr>{HEADERS.map((h) => <th key={h || 'open'} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="row-divider">
          {!data?.length ? <tr><td colSpan={HEADERS.length} className="p-6 text-sm text-muted">No days yet. Jobs appear here once a scrape runs.</td></tr> : data.map(row)}
        </tbody>
      </table>
    </div>
  );
}
