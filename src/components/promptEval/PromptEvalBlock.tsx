import { useState } from 'react';
import useSWR from 'swr';
import { Link, useNavigate } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import * as api from '../../api/endpoints';
import Button from '../Button';
import { EmptyState } from '../states';
import { formatScore, isRunActive, runDate } from './format';
import NewEvalPanel from './NewEvalPanel';
import RoleRadar, { MetricToggle, type RadarMetric } from './RoleRadar';
import RunsTable from './RunsTable';

/**
 * Profile page block (inside the Profile tab's More fold): start an eval for this profile and see how its last runs
 * scored. `embedded` is accepted for its caller; the block always renders this way (its old fold of its own was
 * unused).
 */
export default function PromptEvalBlock({ accountId }: { accountId: string; embedded?: boolean }) {
  const navigate = useNavigate();
  const [showNew, setShowNew] = useState(false);
  const [metric, setMetric] = useState<RadarMetric>('match');
  const { data, error, isLoading, mutate } = useSWR(
    ['prompt-eval-runs', accountId, 5],
    () => api.listPromptEvalRuns({ accountId, limit: 5 }),
    { refreshInterval: (latest) => (latest?.runs.some((r) => isRunActive(r.status)) ? 3000 : 0) },
  );
  const runs = data?.runs ?? [];
  const latestDone = runs.find((r) => r.status === 'done');

  const summary = !data
    ? error
      ? "Couldn't load the runs"
      : 'Loading…'
    : latestDone
      ? `Last run: ${formatScore(latestDone.avgMatch)} match · ${formatScore(latestDone.avgBelievability)} believability · ${runDate(latestDone.createdAt)}`
      : runs.length
        ? 'A run is in progress'
        : 'No evals yet';

  return (
    <>
      <h3 className="card-title flex flex-wrap items-baseline gap-x-3">
        Prompt tests <span className="text-xs font-normal text-muted">{summary}</span>
      </h3>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            Scores this profile's resume prompt against sample job descriptions: one tailored resume per JD, judged for match and believability.
          </p>
          <Button size="sm" icon={<FlaskConical className="h-4 w-4" aria-hidden />} onClick={() => setShowNew(true)}>
            Run eval for this profile
          </Button>
        </div>

        {latestDone && (
          <section className="panel p-4">
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="card-title">Latest run by role</h3>
              <MetricToggle value={metric} onChange={setMetric} />
            </header>
            <RoleRadar series={[{ id: latestDone._id, label: latestDone.label || 'Latest run', scores: latestDone.roleScores }]} metric={metric} height={260} />
          </section>
        )}

        <RunsTable
          runs={runs}
          loading={!data && isLoading}
          error={data ? undefined : error}
          onRetry={() => void mutate()}
          empty={<EmptyState compact title="No evals yet" description="Run one to score this profile's prompt against the sample job descriptions." />}
          showProfile={false}
          compact
        />
        <p className="text-right">
          <Link to="/resume/eval" className="link-inline text-sm">
            All runs and job descriptions
          </Link>
        </p>
      </div>

      <NewEvalPanel open={showNew} onClose={() => setShowNew(false)} accountId={accountId} onStarted={(runId) => navigate(`/resume/eval/${runId}`)} />
    </>
  );
}
