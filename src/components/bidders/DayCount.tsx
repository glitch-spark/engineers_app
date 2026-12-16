import type * as api from '../../api/endpoints';

/** Tooltip of a day counted from the bidder's folders (not reviewed bids). */
export const FOLDER_TIP = 'Folder count, not reviewed';

/** One day's approved count with an amber pending badge; "–" for future days, greyed for folder counts. */
export function DayCount({ c, future }: { c: api.BidCounts & { source?: string; error?: string | null }; future: boolean }) {
  if (future) return <span className="text-muted">–</span>;
  if (c.error) return <span title={c.error} className="text-amber-700 dark:text-amber-300">⚠<span className="sr-only"> {c.error}</span></span>;
  const folder = c.source === 'folders';
  return (
    <span className="inline-flex items-center gap-1" title={folder ? FOLDER_TIP : undefined}>
      <span className={folder ? 'text-muted' : c.approved ? 'font-medium text-strong' : 'text-muted'}>{c.approved ?? '—'}</span>
      {!!c.pending && (
        <span className="badge-warning px-1.5 py-0 leading-5" title={`${c.pending} pending`}>
          {c.pending}
          <span className="sr-only"> pending</span>
        </span>
      )}
    </span>
  );
}
