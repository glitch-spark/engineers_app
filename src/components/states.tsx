import type { ReactNode } from 'react';
import Button from './Button';
import Spinner from './Spinner';
import { friendlyMessage } from '../lib/notify';

/**
 * The three states of every data view (docs/ui-ux-guidelines.md §5): loading, error (with Retry — never the empty
 * state for a failed request) and empty. `compact` versions sit inside a card, panel or table row: no box of their own.
 */

/** Small boxes while their data loads (a skeleton is better when the final layout is known). */
export function LoadingState({
  label = 'Loading…',
  size = 'md',
  className = '',
}: {
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const sm = size === 'sm';
  return (
    <div
      role="status"
      className={`flex items-center justify-center text-zinc-600 dark:text-zinc-400 ${
        sm ? 'gap-2 py-6 text-xs' : 'gap-3 py-12 text-sm'
      } ${className}`}
    >
      <Spinner size={sm ? 'sm' : 'md'} className="text-sky-600 dark:text-sky-400" />
      <span>{label}</span>
    </div>
  );
}

/** A failed request: what failed, why in plain words, and Retry. */
export function ErrorState({
  title,
  error,
  onRetry,
  retrying = false,
  action,
  compact = false,
  className = '',
}: {
  /** What failed, e.g. "Couldn't load interviews". */
  title: string;
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  /** A second way out next to Retry (e.g. Sign out). */
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center gap-1 text-center text-sm ${
        compact ? 'px-4 py-6 text-red-700 dark:text-red-400' : 'alert-error px-6 py-10'
      } ${className}`}
    >
      <p className="font-medium">{title}</p>
      <p className="max-w-md text-zinc-600 dark:text-zinc-400">
        {friendlyMessage(error, 'Check your connection and try again.')}
      </p>
      {(onRetry || action) && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button variant="outline" size="sm" busy={retrying} busyLabel="Retrying…" onClick={onRetry}>
              Retry
            </Button>
          )}
          {action}
        </div>
      )}
    </div>
  );
}

/** Nothing to show yet: say so in one helpful sentence and, when it makes sense, offer the next step. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className = '',
}: {
  /** Decorative (it is hidden from screen readers). */
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`empty-state ${
        compact ? 'rounded-none border-0 bg-transparent px-4 py-6 shadow-none dark:bg-transparent' : ''
      } ${className}`}
    >
      {icon && (
        <div aria-hidden="true" className="mb-3 text-zinc-400 dark:text-zinc-500">
          {icon}
        </div>
      )}
      <p className="empty-state-title">{title}</p>
      {description && <div className="empty-state-desc">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Ragged bar lengths so skeleton rows read as text, not as a grid of blocks. */
const SKELETON_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3'];

/**
 * The loading / error / empty rows of a table body, in that order of precedence: skeleton rows while `loading`,
 * else an `ErrorState` row when `error` (so a failed request never reads as "no data"), else the `empty` row.
 * Renders nothing when none applies.
 */
export function TableStateRow({
  colSpan,
  loading = false,
  error,
  onRetry,
  retrying = false,
  empty,
  errorTitle = "Couldn't load this list",
  skeletonRows = 3,
}: {
  colSpan: number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Retry is in flight: its button shows "Retrying…". */
  retrying?: boolean;
  /** Shown when there is nothing to list: usually `<EmptyState compact … />`; falsy renders nothing. */
  empty?: ReactNode;
  errorTitle?: string;
  skeletonRows?: number;
}) {
  if (loading) {
    return (
      <>
        {Array.from({ length: skeletonRows }, (_, row) => (
          <tr key={row}>
            {Array.from({ length: colSpan }, (_, col) => (
              <td key={col} className="px-4 py-3">
                {row === 0 && col === 0 && (
                  <span role="status" className="sr-only">
                    Loading…
                  </span>
                )}
                <span aria-hidden="true" className={`skeleton block h-4 animate-pulse ${SKELETON_WIDTHS[(row + col) % 3]}`} />
              </td>
            ))}
          </tr>
        ))}
      </>
    );
  }
  if (error) {
    return (
      <tr>
        <td colSpan={colSpan}>
          <ErrorState compact title={errorTitle} error={error} onRetry={onRetry} retrying={retrying} />
        </td>
      </tr>
    );
  }
  if (empty) {
    return (
      <tr>
        <td colSpan={colSpan}>{empty}</td>
      </tr>
    );
  }
  return null;
}

// Small load-state parts for blocks too small for the boxes above (a line in a card, a toolbar, a banner slot).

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
