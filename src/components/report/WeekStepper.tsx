import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Spinner from '../Spinner';

/**
 * The one week navigator of the app's week pages (Plans, Home, a bidder's pay week): ‹ label ›, then "This week" when
 * another week is shown. `loading`: the next week is on its way while the page keeps the old one on screen — the
 * buttons stay focusable (`aria-disabled`, clicks ignored, like `Pagination`), so a focused arrow keeps its focus, and a
 * small spinner shows in a slot that is always reserved (nothing moves when it appears).
 */
export default function WeekStepper({
  label,
  onPrev,
  onNext,
  canPrev = true,
  canNext = true,
  onThisWeek,
  loading = false,
  className = '',
}: {
  /** The week, announced politely when it changes. */
  label: ReactNode;
  onPrev: () => void;
  onNext: () => void;
  canPrev?: boolean;
  canNext?: boolean;
  /** Offers "This week" (another week is shown). */
  onThisWeek?: () => void;
  loading?: boolean;
  className?: string;
}) {
  const busy = loading || undefined;
  const run = (fn: () => void) => () => {
    if (!loading) fn();
  };
  const progress = loading ? ' cursor-progress' : '';
  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`} aria-busy={busy}>
      <button type="button" className={`btn-icon${progress}`} aria-label="Previous week" aria-disabled={busy} disabled={!canPrev} onClick={run(onPrev)}>
        <ChevronLeft size={18} aria-hidden />
      </button>
      <span className="min-w-[9rem] text-center text-sm font-medium text-strong" aria-live="polite">
        {label}
      </span>
      <button type="button" className={`btn-icon${progress}`} aria-label="Next week" aria-disabled={busy} disabled={!canNext} onClick={run(onNext)}>
        <ChevronRight size={18} aria-hidden />
      </button>
      {onThisWeek && (
        <button type="button" className={`btn-outline btn-sm ml-1${progress}`} aria-disabled={busy} onClick={run(onThisWeek)}>
          This week
        </button>
      )}
      <span className="inline-flex w-4 justify-center" aria-hidden>
        {loading && <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />}
      </span>
    </div>
  );
}
