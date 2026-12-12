import { forwardRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Square, Trash2 } from 'lucide-react';
import type { PromptEvalRun } from '../../api/endpoints';
import { formatUsd } from '../../lib/modelCost';
import Button from '../Button';
import Spinner from '../Spinner';
import { TableStateRow } from '../states';
import { RUN_STATUS_BADGE, RUN_STATUS_LABEL, formatScore, isRunActive, judgeLabel, modelShort, promptModeLabel, runDateTime, runTitle, scoreClass } from './format';

/**
 * Runs list: tick runs to compare them, open one for its rows, or delete it. Loading shows skeleton rows, a failed
 * load an error with Retry (never `empty`), and `busy` dims the rows while a new filter loads. The wrapper is a
 * focusable region (`ref`), the fallback focus after a row is deleted.
 */
const RunsTable = forwardRef<HTMLDivElement, {
  runs: PromptEvalRun[];
  loading: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Shown when the list is empty (usually an `EmptyState compact` that knows the filters). */
  empty: ReactNode;
  /** A new filter is loading while these rows are still shown. */
  busy?: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  onDelete?: (run: PromptEvalRun) => void;
  /** Adds a Stop button to runs that are still running. */
  onStop?: (run: PromptEvalRun) => void;
  showProfile?: boolean;
  compact?: boolean;
}>(function RunsTable(
  { runs, loading, error, onRetry, empty, busy = false, selected, onToggle, onDelete, onStop, showProfile = true, compact = false },
  ref,
) {
  const selectable = !!selected && !!onToggle;
  const cols = 9 + (selectable ? 1 : 0) + (showProfile ? 1 : 0) + (onDelete ? 1 : 0);
  const showRows = !loading && !error && runs.length > 0;
  return (
    <div
      ref={ref}
      role="region"
      aria-label="Prompt eval runs"
      tabIndex={-1}
      aria-busy={busy || undefined}
      className="table-wrap refresh-region focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400"
    >
      <table className="min-w-full text-sm">
        <thead className="table-head whitespace-nowrap">
          <tr>
            {selectable && (
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Compare</span>
              </th>
            )}
            <th scope="col" className="px-3 py-2 text-left font-medium">When</th>
            {showProfile && <th scope="col" className="px-3 py-2 text-left font-medium">Profile</th>}
            <th scope="col" className="px-3 py-2 text-left font-medium">Label</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Models</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">JDs</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Match</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Believability</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Cost</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Status</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              <span className="sr-only">Open or stop</span>
            </th>
            {onDelete && (
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Delete</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {showRows ? (
            runs.map((run) => {
              const active = isRunActive(run.status);
              const title = runTitle(run);
              return (
                <tr key={run._id} data-run-id={run._id} className="table-row align-middle">
                  {selectable && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-zinc-300 text-sky-700 focus-ring dark:border-zinc-600"
                        checked={selected!.has(run._id)}
                        onChange={() => onToggle!(run._id)}
                        disabled={active}
                        aria-label={`Compare run ${title}${active ? ' (still running)' : ''}`}
                      />
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-2 text-body">{runDateTime(run.createdAt)}</td>
                  {showProfile && (
                    <td className="px-3 py-2">
                      <Link to={`/accounts/${run.accountId}?tab=prompts`} className="link-inline">
                        {run.accountName}
                      </Link>
                    </td>
                  )}
                  <td className="max-w-[14rem] truncate px-3 py-2 text-body" title={run.label ?? undefined}>
                    {run.label || <span className="text-faint">—</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted">
                    <div><span className="sr-only">Resume model: </span>{modelShort(run.resumeModelId)}</div>
                    {!compact && <div>judge: {judgeLabel(run)}</div>}
                    {!compact && <div className="font-sans">{promptModeLabel(run)}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {run.counts.done}/{run.counts.total}
                    {run.counts.failed > 0 && <span className="ml-1 text-xs text-red-700 dark:text-red-400">{run.counts.failed} failed</span>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className={scoreClass(run.avgMatch)}>
                      <span className="sr-only">Average match </span>
                      {formatScore(run.avgMatch)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className={scoreClass(run.avgBelievability)}>
                      <span className="sr-only">Average believability </span>
                      {formatScore(run.avgBelievability)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted">{formatUsd(run.totalCostUsd)}</td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap items-center gap-1">
                      <span className={`${RUN_STATUS_BADGE[run.status]} gap-1`}>
                        {active && <Spinner size="xs" />}
                        {RUN_STATUS_LABEL[run.status]}
                      </span>
                      {run.cachedRows > 0 && (
                        <span className="badge-neutral" title="Resumes reused from the cache: identical prompt + JD + model seen before, so these rows show no run-to-run variance">
                          cached {run.cachedRows}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {/* Right-aligned: Open keeps its place on every row, Stop appears to its left while a run runs. */}
                    <span className="inline-flex items-center justify-end gap-1">
                      {active && onStop && (
                        <Button
                          variant="outline"
                          size="sm"
                          data-row-stop=""
                          icon={<Square className="h-3.5 w-3.5" aria-hidden />}
                          aria-label={`Stop run ${title}`}
                          onClick={() => onStop(run)}
                        >
                          Stop
                        </Button>
                      )}
                      <Link to={`/resume/eval/${run._id}`} data-row-open="" className="btn-outline btn-sm" aria-label={`Open run ${title}`}>
                        Open
                      </Link>
                    </span>
                  </td>
                  {onDelete && (
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="btn-icon"
                        data-row-delete=""
                        onClick={() => onDelete(run)}
                        aria-label={`Delete run ${title}`}
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })
          ) : (
            <TableStateRow
              colSpan={cols}
              loading={loading}
              error={error}
              onRetry={onRetry}
              errorTitle="Couldn't load the eval runs"
              empty={empty}
            />
          )}
        </tbody>
      </table>
    </div>
  );
});

export default RunsTable;
