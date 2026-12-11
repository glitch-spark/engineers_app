import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { Link, useNavigate } from 'react-router-dom';
import { GitCompareArrows, RotateCcw, Square, Trash2 } from 'lucide-react';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { PromptEvalRow, PromptEvalRun } from '../../api/endpoints';
import { formatUsd } from '../../lib/modelCost';
import { notify } from '../../lib/notify';
import Button from '../Button';
import Spinner from '../Spinner';
import { SkeletonCard } from '../LoadingSpinner';
import { EmptyState, ErrorState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import {
  PROMPT_SOURCE_LABEL,
  ROLE_LABEL,
  ROW_STATUS_BADGE,
  ROW_STATUS_LABEL,
  RUN_STATUS_BADGE,
  RUN_STATUS_LABEL,
  STOP_RUN_QUESTION,
  formatDuration,
  formatScore,
  UNIT_PICK_LABEL,
  isRunActive,
  judgeLabel,
  modelShort,
  promptModeLabel,
  runDateTime,
  runTitle,
  scoreClass,
} from './format';
import RoleRadar, { MetricToggle, type RadarMetric } from './RoleRadar';
import RowDetailPanel from './RowDetailPanel';

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="stat-card">
      <div className="stat-card-label">{label}</div>
      <div className="stat-card-value">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** Whole-profile runs: how each resume unit scored on the job descriptions it was given. */
function UnitScores({ run }: { run: PromptEvalRun }) {
  const units = run.units ?? [];
  return (
    <section className="panel p-4">
      <h3 className="card-title">Score per unit</h3>
      <p className="hint mb-2 mt-0.5">Averages over the scored job descriptions each unit generated.</p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 pr-3 text-left font-medium">Unit</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Match</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Believability</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Job descriptions</th>
              <th scope="col" className="py-1 text-right font-medium">Picked by hand</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {units.map((u) => {
              const rows = run.rows.filter((r) => r.unitId === u.id);
              const score = run.unitScores?.[u.id];
              const manual = rows.filter((r) => r.unitPick === 'manual').length;
              return (
                <tr key={u.id}>
                  <td className="py-1.5 pr-3">
                    <span className="text-strong">{u.name}</span>
                    {u.edited && <span className="badge-info ml-1">edited</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {rows.length ? <span className={scoreClass(score?.match)}>{formatScore(score?.match)}</span> : <span className="text-faint">—</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {rows.length ? (
                      <span className={scoreClass(score?.believability)}>{formatScore(score?.believability)}</span>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{rows.length || <span className="text-faint">not used</span>}</td>
                  <td className="py-1.5 text-right tabular-nums">{manual}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** What the run page looks like while it loads: the header, the four stat cards, the radar and the rows. */
function RunSkeleton() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading the run…</span>
      <div aria-hidden="true" className="space-y-2">
        <div className="h-6 w-72 max-w-full animate-pulse skeleton" />
        <div className="h-4 w-96 max-w-full animate-pulse skeleton" />
      </div>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonCard key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <SkeletonCard className="h-72 rounded-xl" />
    </div>
  );
}

/** What the polite status line says about a run: its progress while it runs, then how it ended. */
function useRunAnnouncement(run: PromptEvalRun | undefined): string {
  const [text, setText] = useState('');
  const previous = useRef<PromptEvalRun['status'] | null>(null);
  useEffect(() => {
    if (!run) return;
    const was = previous.current;
    previous.current = run.status;
    if (isRunActive(run.status)) setText(`Run in progress, ${run.counts.done} of ${run.counts.total} done.`);
    else if (was && isRunActive(was)) {
      setText(
        run.status === 'failed'
          ? 'Run failed.'
          : run.status === 'stopped'
            ? `Run stopped: ${run.counts.done} of ${run.counts.total} done.`
            : `Run finished: average match ${formatScore(run.avgMatch)}, believability ${formatScore(run.avgBelievability)}.`,
      );
    }
  }, [run]);
  return text;
}

/** One run: aggregates, the per-role radar, the prompt it used, and every scored JD. */
export default function RunDetail({ runId, onRerun }: { runId: string; onRerun: (run: PromptEvalRun) => void }) {
  const navigate = useNavigate();
  const { data: run, error, isValidating, mutate } = useSWR(['prompt-eval-run', runId], () => api.getPromptEvalRun(runId), {
    refreshInterval: (latest) => (latest && isRunActive(latest.status) ? 3000 : 0),
  });
  const [metric, setMetric] = useState<RadarMetric>('match');
  const [openRow, setOpenRow] = useState<PromptEvalRow | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  const announcement = useRunAnnouncement(run);
  /** Takes the focus when Stop leaves the page (the run is over): the next action in the same group. */
  const rerunRef = useRef<HTMLButtonElement>(null);

  // The status line is the second child in every branch, so it stays mounted from the first load to the end of the
  // run: both the progress and the finish are announced.
  const withStatus = (body: React.ReactNode) => (
    <>
      {body}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );

  if (!run) {
    if (!error) return withStatus(<RunSkeleton />);
    if (error instanceof ApiError && error.status === 404) {
      return withStatus(
        <EmptyState
          title="Run not found"
          description="It may have been deleted, or it belongs to someone else."
          action={<Link to="/resume/eval" className="link-inline">Back to runs</Link>}
        />,
      );
    }
    return withStatus(
      <ErrorState
        title="Couldn't load this run"
        error={error}
        onRetry={() => void mutate()}
        retrying={isValidating}
        action={<Link to="/resume/eval" className="btn-outline btn-sm">Back to runs</Link>}
      />,
    );
  }

  const active = isRunActive(run.status);
  const profileMode = run.promptMode === 'profile';
  // Keep the panel's row fresh while polling.
  const currentRow = openRow ? run.rows.find((r) => r.jdId === openRow.jdId) ?? openRow : null;

  async function stopRun() {
    let stopped: PromptEvalRun | undefined;
    const ok = await confirm({
      ...STOP_RUN_QUESTION,
      tone: 'default',
      // The Stop button leaves the page once the run is over: the dialog hands the focus to the next action instead.
      fallbackFocus: rerunRef,
      action: async () => {
        stopped = await api.stopPromptEvalRun(run!._id);
      },
    });
    if (!ok) return;
    // A run that ended on its own while the question was open comes back unchanged: say so instead of "stopped".
    if (stopped?.status === 'stopped') notify.success('Run stopped');
    else notify.info('This run had already finished');
    if (stopped) await mutate(stopped, { revalidate: false });
    else await mutate();
  }

  async function deleteRun() {
    const ok = await confirm({
      title: 'Delete this run?',
      body: 'The scores and generated resumes of this run are removed. Other runs are untouched.',
      confirmLabel: 'Delete run',
      action: () => api.deletePromptEvalRun(run!._id),
    });
    if (!ok) return;
    notify.success('Run deleted');
    navigate('/resume/eval');
  }

  return withStatus(
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="section-title flex flex-wrap items-center gap-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">{runTitle(run)}</span>
            <span className={`${RUN_STATUS_BADGE[run.status]} gap-1`}>
              {active && <Spinner size="xs" />}
              {RUN_STATUS_LABEL[run.status]}
            </span>
          </h2>
          <p className="mt-1 text-sm text-muted">
            <Link to={`/accounts/${run.accountId}?tab=prompts`} className="link-inline">
              {run.accountName}
            </Link>
            {' · '}
            {runDateTime(run.createdAt)}
            {' · resume '}
            <span className="font-mono text-xs">{modelShort(run.resumeModelId)}</span>
            {' · judge '}
            <span className="font-mono text-xs">{judgeLabel(run)}</span>
            {' · '}
            {promptModeLabel(run)}
          </p>
          {run.error && (
            // A stop is something you chose, not a failure: no red.
            <p className={`mt-1 text-sm [overflow-wrap:anywhere] ${run.status === 'stopped' ? 'text-muted' : 'text-red-700 dark:text-red-400'}`}>
              {run.error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {active && (
            <Button variant="outline" size="sm" icon={<Square className="h-4 w-4" aria-hidden />} onClick={() => void stopRun()}>
              Stop run
            </Button>
          )}
          <Button ref={rerunRef} variant="outline" size="sm" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={() => onRerun(run)}>
            Re-run with same settings
          </Button>
          <Link to={`/resume/eval?with=${run._id}`} className="btn-outline btn-sm">
            <GitCompareArrows className="h-4 w-4" aria-hidden /> Compare with…
          </Link>
          <button type="button" className="btn-icon" onClick={() => void deleteRun()} aria-label="Delete run" title="Delete run">
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Avg match" value={<span className={scoreClass(run.avgMatch)}>{formatScore(run.avgMatch)}</span>} sub="location ignored" />
        <Stat label="Avg believability" value={<span className={scoreClass(run.avgBelievability)}>{formatScore(run.avgBelievability)}</span>} sub="reads like a real resume" />
        <Stat
          label="Job descriptions"
          value={`${run.counts.done}/${run.counts.total}`}
          sub={
            <>
              {run.counts.failed > 0 && <span className="text-red-700 dark:text-red-400">{run.counts.failed} failed · </span>}
              {run.cachedRows > 0 ? `${run.cachedRows} resume${run.cachedRows === 1 ? '' : 's'} from cache` : 'all freshly generated'}
              {run.cachedJudgeRows > 0 &&
                (run.judgeMode === 'rules'
                  ? ` · ${run.cachedJudgeRows} JD reading${run.cachedJudgeRows === 1 ? '' : 's'} reused`
                  : ` · ${run.cachedJudgeRows} verdict${run.cachedJudgeRows === 1 ? '' : 's'} from cache`)}
            </>
          }
        />
        <Stat label="Cost" value={formatUsd(run.totalCostUsd)} sub={run.durationMs != null ? formatDuration(run.durationMs) : active ? 'running…' : undefined} />
      </div>

      {profileMode && <UnitScores run={run} />}

      <div className="grid gap-4 lg:grid-cols-5 lg:items-start">
        <section className="panel p-4 lg:col-span-3">
          <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="card-title">Score per role</h3>
            <MetricToggle value={metric} onChange={setMetric} />
          </header>
          <RoleRadar series={[{ id: run._id, label: runTitle(run), scores: run.roleScores }]} metric={metric} />
        </section>
        <section className="panel p-4 lg:col-span-2">
          <h3 className="card-title">{profileMode ? 'Prompts used' : 'Prompt used'}</h3>
          <p className="hint mb-2 mt-0.5">
            {profileMode
              ? 'Each unit’s prompt as this run used it; its template came from the profile.'
              : `${run.units?.[0] ? `${run.units[0].name} · ` : ''}${PROMPT_SOURCE_LABEL[run.promptSource]}`}
          </p>
          {profileMode ? (
            <ul className="max-h-72 space-y-1 overflow-auto overscroll-contain">
              {(run.units ?? []).map((u) => (
                <li key={u.id}>
                  <details className="rounded-lg border border-zinc-200 dark:border-zinc-700">
                    <summary className="flex cursor-pointer items-center gap-2 px-2 py-1 text-sm">
                      <span className="text-strong">{u.name}</span>
                      {u.edited && <span className="badge-info">edited for this run</span>}
                    </summary>
                    <pre className="code-block rounded-none border-0 border-t text-body">
                      {u.body || 'No custom prompt text; the built-in rules ran alone.'}
                    </pre>
                  </details>
                </li>
              ))}
            </ul>
          ) : run.promptBody ? (
            <pre className="code-block max-h-72 overscroll-contain text-body">{run.promptBody}</pre>
          ) : (
            <p className="text-sm text-muted">No custom prompt text; the built-in rules ran alone.</p>
          )}
        </section>
      </div>

      <div className="table-wrap">
        <table className="min-w-full text-sm">
          <thead className="table-head whitespace-nowrap">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Role</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Job description</th>
              {profileMode && <th scope="col" className="px-3 py-2 text-left font-medium">Unit</th>}
              <th scope="col" className="px-3 py-2 text-left font-medium">Resume model</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Judge</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Match</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Believability</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Status</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody>
            {run.rows.length === 0 && (
              <tr>
                <td colSpan={profileMode ? 9 : 8}>
                  <EmptyState compact title="No job descriptions in this run" description="Its rows appear here as they are generated and judged." />
                </td>
              </tr>
            )}
            {run.rows.map((row) => {
              const busy = row.status === 'generating' || row.status === 'judging';
              return (
                // A real button in the title cell, stretched over the whole row, opens the details: the row keeps its
                // cells (and their scores) for screen readers.
                <tr key={row.jdId} className="table-row reveal-scope relative align-middle">
                  <td className="px-3 py-2">
                    <span className="badge-neutral">{ROLE_LABEL[row.role]}</span>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setOpenRow(row)}
                      className="text-left font-medium text-strong hover:underline focus-visible:outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400"
                    >
                      {row.jdTitle}
                    </button>
                    <div className="text-xs text-muted">{row.jdCompany}</div>
                  </td>
                  {profileMode && (
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="text-body">{row.unitName ?? '—'}</span>
                      {row.unitPick && (
                        <span className={`${row.unitPick === 'manual' ? 'badge-info' : 'badge-neutral'} ml-1`} title={row.unitReason ?? undefined}>
                          {UNIT_PICK_LABEL[row.unitPick]}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="font-mono text-xs text-muted">{modelShort(row.genModelId ?? row.genModel)}</span>
                    {row.genCached && <span className="badge-neutral ml-1" title="Reused from the cache">cached</span>}
                    {row.genFallbackUsed && <span className="badge-warning ml-1">fallback</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="font-mono text-xs text-muted">
                      {row.judgeModel === 'rules' ? 'rules' : row.judgeModelId || row.judgeModel ? modelShort(row.judgeModelId ?? row.judgeModel) : '—'}
                    </span>
                    {row.judgeCached && (
                      <span className="badge-neutral ml-1" title={row.judgeModel === 'rules' ? 'JD reading reused from an earlier run' : 'Verdict reused from the cache'}>
                        cached
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className={scoreClass(row.verdict?.matchScore)}>{formatScore(row.verdict?.matchScore)}</span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className={scoreClass(row.verdict?.believabilityScore)}>{formatScore(row.verdict?.believabilityScore)}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className={`${ROW_STATUS_BADGE[row.status]} gap-1`}>
                      {busy && <Spinner size="xs" />}
                      {ROW_STATUS_LABEL[row.status]}
                    </span>
                    {row.error && (
                      <div className="mt-0.5 max-w-[16rem] truncate text-xs text-red-700 reveal-on-focus dark:text-red-400" title={row.error}>
                        {row.error}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted">{formatDuration(row.durationMs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <RowDetailPanel run={run} row={currentRow} onClose={() => setOpenRow(null)} />
      {confirmDialog}
    </div>,
  );
}
