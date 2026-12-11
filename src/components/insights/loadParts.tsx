// Small load-state parts for the blocks of the Bids, Plans, Home and Statistics pages that are too small for the shared
// `LoadingState` / `ErrorState` boxes (a line in a card, a toolbar, a banner slot). Candidates for src/components/states.tsx.
import Button from '../Button';
import Spinner from '../Spinner';
import { friendlyMessage } from '../../lib/notify';

/** A refetch runs while the old data stays on screen: a small spinner for a toolbar or filter bar, announced once. */
export function RefreshSpinner({ label = 'Updating…', className = '' }: { label?: string; className?: string }) {
  return (
    <span role="status" className={`inline-flex items-center ${className}`}>
      <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * A failed read that fits on one line: what failed, why in plain words, and Retry (busy while it runs). `role`: an
 * `alert` by default; `status` for a block that is a to-do rather than an error (To review).
 */
export function InlineError({
  title,
  error,
  onRetry,
  retrying = false,
  role = 'alert',
  className = '',
}: {
  title: string;
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const why = error === undefined ? null : friendlyMessage(error, 'Check your connection and try again.');
  return (
    <div role={role} className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${className}`}>
      <p className="min-w-0 break-words">
        <span className="font-medium text-red-700 dark:text-red-400">{title}.</span>
        {why && <span className="text-zinc-600 dark:text-zinc-400"> {why}</span>}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" busy={retrying} busyLabel="Retrying…" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** Keeps a late block's place while it loads, sized like its one-line form, so nothing below jumps when it arrives. */
export function SlotSkeleton({ label, className = 'h-11' }: { label: string; className?: string }) {
  return (
    <div className={`panel flex items-center px-4 ${className}`} aria-busy="true">
      <span role="status" className="sr-only">{label}</span>
      <span aria-hidden="true" className="skeleton block h-4 w-2/3 max-w-md animate-pulse" />
    </div>
  );
}
