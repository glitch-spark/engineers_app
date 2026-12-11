import { useState } from 'react';
import type { Pagination as PaginationInfo } from '../api/endpoints';

/** Per-page choices every list offers unless it passes its own `sizes`. */
export const PAGE_SIZES = [10, 20, 50, 100];
/** The page size a list starts at (and what the URL omits). */
export const DEFAULT_PAGE_SIZE = 20;

/** Page numbers to show: first, last, and a window around the current page, with gaps as null. */
function pageList(page: number, total: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let p = 1; p <= total; p++) {
    if (p === 1 || p === total || Math.abs(p - page) <= 1) out.push(p);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

/**
 * The pager under (and above) every paginated list. While the next page loads (`loading`, or `info` gone because the
 * request key changed) it stays mounted with the last page it showed, busy: the buttons keep their place and focus
 * (they are `aria-disabled`, not `disabled`, so a focused "Next" is not blurred) and ignore clicks until the page is in.
 */
export default function Pagination({
  info,
  onPage,
  pageSize,
  onPageSize,
  sizes = PAGE_SIZES,
  label,
  loading,
}: {
  info: PaginationInfo | undefined;
  onPage: (page: number) => void;
  /** Shows the per-page picker when given. */
  pageSize?: number;
  onPageSize?: (size: number) => void;
  /** Choices in the per-page picker. */
  sizes?: number[];
  /** Distinguishes the top and bottom bars for screen readers. */
  label: string;
  /** The list is fetching another page (e.g. SWR `isValidating` with `keepPreviousData`). Pass it: when it is
   *  `false` with no `info` (the next page failed), the pager shows the last page and works again. */
  loading?: boolean;
}) {
  // The last page info seen, shown while a new key has no data yet (storing it during render is React's
  // "information from previous renders" pattern).
  const [kept, setKept] = useState(info);
  if (info && info !== kept) setKept(info);
  const shown = info ?? kept;
  if (!shown || shown.total === 0) return null;

  // Without a `loading` prop, a missing `info` means the next page is still on its way.
  const busy = loading ?? !info;
  const go = (page: number) => {
    if (!busy) onPage(page);
  };
  const busyClass = busy ? ' cursor-progress opacity-50' : '';
  const from = (shown.page - 1) * shown.limit + 1;
  const to = Math.min(shown.total, shown.page * shown.limit);
  return (
    <nav aria-label={label} aria-busy={busy || undefined} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {shown.totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className={`btn-outline btn-sm${busyClass}`}
            aria-disabled={busy || undefined}
            onClick={() => go(shown.page - 1)}
            disabled={!shown.hasPrev}
          >
            Previous
          </button>
          {pageList(shown.page, shown.totalPages).map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="px-1 text-zinc-500 dark:text-zinc-400" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => go(p)}
                aria-current={p === shown.page ? 'page' : undefined}
                aria-label={`Page ${p}`}
                aria-disabled={busy || undefined}
                className={`${p === shown.page ? 'btn' : 'btn-outline'} btn-sm min-w-[2.25rem] tabular-nums${busyClass}`}
              >
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            className={`btn-outline btn-sm${busyClass}`}
            aria-disabled={busy || undefined}
            onClick={() => go(shown.page + 1)}
            disabled={!shown.hasNext}
          >
            Next
          </button>
          <span className="ml-1 whitespace-nowrap tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
            {from}–{to} of {shown.total}
          </span>
        </div>
      )}
      {onPageSize && (
        <label className="flex items-center gap-2 whitespace-nowrap text-xs text-zinc-500 dark:text-zinc-400">
          Per page
          <span className="select-wrapper w-auto">
            <select
              className="select w-auto rounded-lg py-1 pl-2 pr-7 text-xs"
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
            >
              {sizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </span>
        </label>
      )}
    </nav>
  );
}
