import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { Link } from 'react-router-dom';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { EvalRole, PromptEvalRun } from '../../api/endpoints';
import { formatUsd } from '../../lib/modelCost';
import { useTheme } from '../../theme/ThemeProvider';
import Spinner from '../Spinner';
import { SkeletonCard } from '../LoadingSpinner';
import { EmptyState, ErrorState } from '../states';
import {
  MAX_COMPARE, ROLE_LABEL, RUN_STATUS_BADGE, RUN_STATUS_LABEL, SERIES_COLORS, formatScore, isRunActive, judgeLabel,
  modelShort, promptModeLabel, runDateTime, runTitle, scoreClass,
} from './format';
import RoleRadar, { MetricToggle, type RadarMetric } from './RoleRadar';

type MatrixRow = { jdId: string; role: EvalRole; title: string; company: string };

const backLink = <Link to="/resume/eval" className="btn-outline btn-sm">Back to runs</Link>;

/** Two to four runs side by side: overlaid radar, per-JD score matrix, prompts next to each other. */
export default function CompareView({ ids }: { ids: string[] }) {
  const shown = ids.slice(0, MAX_COMPARE);
  // A run still going keeps refreshing, like its own page does.
  const { data: runs, error, isValidating, mutate } = useSWR(
    shown.length >= 2 ? ['prompt-eval-compare', shown.join(',')] : null,
    () => Promise.all(shown.map((id) => api.getPromptEvalRun(id))),
    { refreshInterval: (latest) => (latest?.some((r) => isRunActive(r.status)) ? 3000 : 0) },
  );
  const [metric, setMetric] = useState<RadarMetric>('match');
  const { theme } = useTheme();
  const mode = theme === 'dark' ? 'dark' : 'light';

  const matrix = useMemo<MatrixRow[]>(() => {
    const seen = new Map<string, MatrixRow>();
    for (const run of runs ?? []) {
      for (const row of run.rows) {
        if (!seen.has(row.jdId)) seen.set(row.jdId, { jdId: row.jdId, role: row.role, title: row.jdTitle, company: row.jdCompany });
      }
    }
    return [...seen.values()];
  }, [runs]);

  if (shown.length < 2) {
    return (
      <EmptyState
        title="Pick at least two runs to compare"
        description="Tick runs in the list, then use the Compare button."
        action={<Link to="/resume/eval" className="link-inline">Back to runs</Link>}
      />
    );
  }
  if (!runs && !error) {
    return (
      <div role="status" className="space-y-6">
        <span className="sr-only">Loading the runs…</span>
        <SkeletonCard className="h-96 rounded-xl" />
        <SkeletonCard className="h-64 rounded-xl" />
      </div>
    );
  }
  if (!runs) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <EmptyState
          title="One of these runs can't be shown"
          description="It may have been deleted, or it belongs to someone else."
          action={backLink}
        />
      );
    }
    return (
      <ErrorState title="Couldn't load the runs" error={error} onRetry={() => void mutate()} retrying={isValidating} action={backLink} />
    );
  }

  const score = (run: PromptEvalRun, jdId: string) => run.rows.find((r) => r.jdId === jdId);
  const best = (jdId: string, key: 'matchScore' | 'believabilityScore') =>
    Math.max(...runs.map((run) => score(run, jdId)?.verdict?.[key] ?? -1));

  return (
    <div className="space-y-6">
      {ids.length > MAX_COMPARE && <p className="banner-info text-sm">Showing the first {MAX_COMPARE} of {ids.length} selected runs.</p>}

      <section className="panel p-4">
        <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="card-title">Score per role</h3>
          <MetricToggle value={metric} onChange={setMetric} />
        </header>
        <RoleRadar series={runs.map((run) => ({ id: run._id, label: runTitle(run), scores: run.roleScores }))} metric={metric} height={380} />
      </section>

      <div className="table-wrap">
        <table className="min-w-full text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className="px-3 py-2 text-left align-top font-medium">Job description</th>
              {runs.map((run, i) => {
                const active = isRunActive(run.status);
                return (
                  <th key={run._id} scope="col" className="min-w-[12rem] px-3 py-2 text-left align-top font-normal">
                    <div className="flex items-start gap-2">
                      <span className="mt-1 inline-block h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: SERIES_COLORS[i % SERIES_COLORS.length][mode] }} aria-hidden />
                      <Link to={`/resume/eval/${run._id}`} className="link-inline min-w-0 font-medium normal-case tracking-normal [overflow-wrap:anywhere]">
                        {runTitle(run)}
                      </Link>
                    </div>
                    <div className="mt-1 text-xs normal-case tracking-normal text-muted">
                      {run.accountName} · {runDateTime(run.createdAt)}
                    </div>
                    <div className="mt-0.5 font-mono text-xs normal-case tracking-normal text-muted">
                      {modelShort(run.resumeModelId)} · judge {judgeLabel(run)}
                    </div>
                    <div className="mt-0.5 text-xs normal-case tracking-normal text-muted">{promptModeLabel(run)}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 normal-case tracking-normal">
                      {run.status !== 'done' && (
                        <span className={`${RUN_STATUS_BADGE[run.status]} gap-1`}>
                          {active && <Spinner size="xs" />}
                          {RUN_STATUS_LABEL[run.status]}
                        </span>
                      )}
                      <span className={scoreClass(run.avgMatch)}>
                        <span aria-hidden>M</span>
                        <span className="sr-only">Average match</span> {formatScore(run.avgMatch)}
                      </span>
                      <span className={scoreClass(run.avgBelievability)}>
                        <span aria-hidden>B</span>
                        <span className="sr-only">Average believability</span> {formatScore(run.avgBelievability)}
                      </span>
                      <span className="text-xs tabular-nums text-muted">{formatUsd(run.totalCostUsd)}</span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {matrix.length === 0 && (
              <tr>
                <td colSpan={runs.length + 1}>
                  <EmptyState compact title="No job descriptions scored yet" description="Rows appear here as the runs judge them." />
                </td>
              </tr>
            )}
            {matrix.map((m) => {
              const bestMatch = best(m.jdId, 'matchScore');
              const bestBelievability = best(m.jdId, 'believabilityScore');
              return (
                <tr key={m.jdId} className="table-row align-middle">
                  <td className="px-3 py-2">
                    <span className="badge-neutral mr-2">{ROLE_LABEL[m.role]}</span>
                    <span className="text-strong">{m.title}</span>
                    <span className="text-muted"> · {m.company}</span>
                  </td>
                  {runs.map((run) => {
                    const row = score(run, m.jdId);
                    if (!row) {
                      return (
                        <td key={run._id} className="px-3 py-2 text-faint">
                          —
                        </td>
                      );
                    }
                    if (!row.verdict) {
                      return (
                        <td key={run._id} className="px-3 py-2">
                          <span className={row.status === 'failed' ? 'badge-danger' : 'badge-neutral'} title={row.error ?? undefined}>
                            {row.status === 'failed' ? 'failed' : row.status}
                            {row.error && <span className="sr-only">: {row.error}</span>}
                          </span>
                        </td>
                      );
                    }
                    const v = row.verdict;
                    return (
                      <td key={run._id} className="whitespace-nowrap px-3 py-2">
                        <span className={`${scoreClass(v.matchScore)} ${v.matchScore === bestMatch ? 'font-semibold ring-1 ring-current' : ''}`} title="Match">
                          <span aria-hidden>M</span>
                          <span className="sr-only">Match</span> {v.matchScore}
                          {v.matchScore === bestMatch && <span className="sr-only"> (best)</span>}
                        </span>{' '}
                        <span className={`${scoreClass(v.believabilityScore)} ${v.believabilityScore === bestBelievability ? 'font-semibold ring-1 ring-current' : ''}`} title="Believability">
                          <span aria-hidden>B</span>
                          <span className="sr-only">Believability</span> {v.believabilityScore}
                          {v.believabilityScore === bestBelievability && <span className="sr-only"> (best)</span>}
                        </span>
                        {row.genCached && <span className="badge-neutral ml-1" title="Resume reused from the cache">cached</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">M = match (location ignored), B = believability. The best value per row is outlined. Single-call judge scores vary by a few points; read differences for direction.</p>

      <section>
        <h3 className="card-title mb-2">Prompts</h3>
        {/* One column per run on wide screens; they stack on narrow ones instead of shrinking to slivers. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
          {runs.map((run) => (
            <div key={run._id} className="panel min-w-0 p-3">
              <div className="mb-2 text-xs font-medium text-body [overflow-wrap:anywhere]">{runTitle(run)}</div>
              {run.promptMode === 'profile' ? (
                <div className="max-h-96 space-y-2 overflow-auto overscroll-contain">
                  {(run.units ?? []).map((u) => (
                    <div key={u.id}>
                      <div className="text-xs font-medium text-strong">
                        {u.name}
                        {u.edited && <span className="badge-info ml-1">edited</span>}
                      </div>
                      <pre className="whitespace-pre-wrap text-xs text-body [overflow-wrap:anywhere]">{u.body || 'No custom prompt text.'}</pre>
                    </div>
                  ))}
                </div>
              ) : run.promptBody ? (
                <pre className="code-block max-h-96 overscroll-contain text-body [overflow-wrap:anywhere]">{run.promptBody}</pre>
              ) : (
                <p className="text-xs text-muted">No custom prompt text.</p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
