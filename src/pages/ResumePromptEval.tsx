import { useEffect, useId, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GitCompareArrows, Plus, X } from 'lucide-react';
import * as api from '../api/endpoints';
import type { PromptEvalRun } from '../api/endpoints';
import { useAuth } from '../auth/useAuth';
import Button from '../components/Button';
import PageHeader from '../components/PageHeader';
import Select from '../components/Select';
import Tabs from '../components/Tabs';
import { EmptyState } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import CompareView from '../components/promptEval/CompareView';
import JdLibrary from '../components/promptEval/JdLibrary';
import NewEvalPanel, { type EvalPrefill } from '../components/promptEval/NewEvalPanel';
import RunDetail from '../components/promptEval/RunDetail';
import RunsTable from '../components/promptEval/RunsTable';
import { MAX_COMPARE, STOP_RUN_QUESTION, isRunActive } from '../components/promptEval/format';
import { notify } from '../lib/notify';
import { useUrlFilters } from '../lib/useUrlFilters';
import {
  RUNS_ALL_USERS, RUNS_CLEAR_KEYS, RUNS_URL_DEFAULTS, parseRunsValues, runsCanClear, runsForUser, runsListParams,
  runsProfiles, type RunsKey,
} from '../lib/promptEvalFilters';
import { teamMembersAZ, useTeamLookup } from '../lib/useFirstTeamMember';

const TABS = [
  { key: 'runs', label: 'Runs' },
  { key: 'jds', label: 'Job descriptions' },
];

type RunsPage = { runs: PromptEvalRun[]; key: string };

/** Sidebar → Prompt Eval: all runs (compare any two to four), one run's detail, and the sample-JD library. */
export default function ResumePromptEvalPage() {
  const { runId } = useParams<{ runId?: string }>();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [showNew, setShowNew] = useState(false);
  const [prefill, setPrefill] = useState<EvalPrefill | undefined>(undefined);

  const isCompare = pathname.endsWith('/compare');
  const compareIds = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean), [params]);
  const tab = params.get('tab') === 'jds' ? 'jds' : 'runs';
  const filterId = useId();
  const [urlValues, patchUrl] = useUrlFilters(RUNS_URL_DEFAULTS);
  // Admins pick whose profiles to see, starting on the first team member A–Z; All users and any pick stay in the URL.
  const team = useTeamLookup(isAdmin);
  const teamMembers = useMemo(() => teamMembersAZ(team.data?.users), [team.data]);
  const defaultUser = isAdmin ? teamMembers[0]?._id ?? '' : '';
  // While the default is unknown nothing is listed, so another user's runs never flash first.
  const userPending = isAdmin && !urlValues.user && team.isLoading;
  const runFilters = useMemo(() => parseRunsValues(urlValues, defaultUser), [urlValues, defaultUser]);
  const accountFilter = runFilters.account;
  const clearFilters = () =>
    patchUrl(Object.fromEntries(RUNS_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<RunsKey, string>>);

  // "Compare with…" from a run page preselects that run.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(params.get('with') ? [params.get('with')!] : []));
  useEffect(() => {
    const w = params.get('with');
    if (w) setSelected((prev) => (prev.has(w) ? prev : new Set([...prev, w])));
  }, [params]);

  const listActive = !runId && !isCompare && tab === 'runs';
  const listParams = runsListParams(runFilters, isAdmin);
  const runsKey = listActive && !userPending ? (['prompt-eval-runs', accountFilter || 'all', listParams.limit] as const) : null;
  const keyId = JSON.stringify(runsKey);
  // Another filter keeps the rows on screen until its own arrive; the list polls while a run is still going.
  const { data, error: runsError, mutate } = useSWR<RunsPage>(
    runsKey,
    async () => ({ ...(await api.listPromptEvalRuns(listParams)), key: keyId }),
    { keepPreviousData: true, refreshInterval: (latest) => (latest?.runs.some((r) => isRunActive(r.status)) ? 3000 : 0) },
  );
  const current = data?.key === keyId;

  const { data: lookup, error: lookupError, mutate: reloadLookup } = useSWR(
    listActive ? 'resume-accounts-lookup' : null,
    () => api.lookupAccounts(),
  );
  const profiles = useMemo(
    () => runsProfiles(lookup?.accounts ?? [], runFilters, isAdmin, user?.id),
    [lookup, runFilters, isAdmin, user?.id],
  );
  const profileIds = useMemo(() => new Set(profiles.map((p) => p._id)), [profiles]);
  // An admin's user filter needs the profiles to narrow the runs: wait for them too (and a failed lookup is an error,
  // not "no runs").
  const needsLookup = isAdmin && runFilters.user !== RUNS_ALL_USERS && !accountFilter;
  const listError = runsError && !current ? runsError : needsLookup && lookupError && !lookup ? lookupError : undefined;
  const runs = useMemo(
    () => (data && !listError ? runsForUser(data.runs, runFilters, isAdmin, profileIds) : []),
    [data, listError, runFilters, isAdmin, profileIds],
  );
  const loading = !listError && (userPending || !data || (needsLookup && !lookup) || (!current && runs.length === 0));
  const retryList = () => {
    void mutate();
    if (lookupError) void reloadLookup();
  };

  const userName = (id: string) => {
    const u = teamMembers.find((m) => m._id === id);
    return u?.name || u?.email || 'this user';
  };
  const empty = accountFilter ? (
    <EmptyState
      compact
      title="No runs for this profile yet"
      description="Start an eval for it, or look at every profile."
      action={<Button variant="outline" size="sm" onClick={() => patchUrl({ account: undefined })}>Show all profiles</Button>}
    />
  ) : isAdmin && runFilters.user !== RUNS_ALL_USERS ? (
    <EmptyState
      compact
      title={`No runs for ${userName(runFilters.user)} yet`}
      description="The list shows one teammate's profiles at a time."
      action={<Button variant="outline" size="sm" onClick={() => patchUrl({ user: RUNS_ALL_USERS, account: undefined })}>Show all users</Button>}
    />
  ) : (
    <EmptyState
      compact
      title="No evals yet"
      description="Start one to score a prompt against the sample job descriptions."
      action={<Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => openNew(undefined)}>New eval</Button>}
    />
  );

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size >= MAX_COMPARE) {
        notify.warn(`Compare up to ${MAX_COMPARE} runs at a time`);
        return prev;
      } else next.add(id);
      return next;
    });
  }

  function openNew(p?: EvalPrefill) {
    setPrefill(p);
    setShowNew(true);
  }

  const [confirm, confirmDialog] = useConfirmDialog();
  const tableRef = useRef<HTMLDivElement>(null);
  /** After a delete: the row whose Delete takes the focus once the deleted row has left the list. */
  const focusAfterDelete = useRef<{ removed: string; next?: string } | null>(null);
  useEffect(() => {
    const pending = focusAfterDelete.current;
    if (!pending || runs.some((r) => r._id === pending.removed)) return;
    focusAfterDelete.current = null;
    const next = pending.next ? tableRef.current?.querySelector<HTMLElement>(`[data-run-id="${pending.next}"] [data-row-delete]`) : null;
    next?.focus();
    if (!next || document.activeElement !== next) tableRef.current?.focus();
  }, [runs]);

  /** After a stop: the run whose Open link takes the focus once its Stop button has left the row. */
  const focusAfterStop = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfterStop.current;
    if (!id) return;
    const run = runs.find((r) => r._id === id);
    if (run && isRunActive(run.status)) return; // the list hasn't caught up yet
    focusAfterStop.current = null;
    const open = tableRef.current?.querySelector<HTMLElement>(`[data-run-id="${id}"] [data-row-open]`);
    open?.focus();
    if (!open || document.activeElement !== open) tableRef.current?.focus();
  }, [runs]);

  async function stopRun(run: PromptEvalRun) {
    let stopped: PromptEvalRun | undefined;
    const ok = await confirm({
      ...STOP_RUN_QUESTION,
      tone: 'default',
      action: async () => {
        stopped = await api.stopPromptEvalRun(run._id);
      },
    });
    if (!ok) return;
    focusAfterStop.current = run._id;
    // A run that ended on its own while the question was open comes back unchanged: say so instead of "stopped".
    if (stopped?.status === 'stopped') notify.success('Run stopped');
    else notify.info('That run had already finished');
    await mutate();
  }

  async function deleteRun(run: PromptEvalRun) {
    const ok = await confirm({
      title: 'Delete this run?',
      body: 'The scores and generated resumes of this run are removed. Other runs are untouched.',
      confirmLabel: 'Delete run',
      action: () => api.deletePromptEvalRun(run._id),
    });
    if (!ok) return;
    const ids = runs.map((r) => r._id);
    const at = ids.indexOf(run._id);
    focusAfterDelete.current = { removed: run._id, next: ids[at + 1] ?? ids[at - 1] };
    notify.success('Run deleted');
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(run._id);
      return next;
    });
    await mutate();
  }

  let content: React.ReactNode;
  if (runId) {
    content = (
      <RunDetail
        runId={runId}
        onRerun={(run) =>
          openNew({
            accountId: run.accountId,
            promptBody: run.promptBody,
            jdIds: run.rows.map((r) => r.jdId),
            label: run.label ?? undefined,
            judgeMode: run.judgeMode ?? 'llm',
            promptMode: run.promptMode ?? 'single',
            unitId: run.promptMode === 'profile' ? undefined : run.units?.[0]?.id,
            unitPrompts:
              run.promptMode === 'profile'
                ? Object.fromEntries((run.units ?? []).filter((u) => u.edited).map((u) => [u.id, u.body ?? '']))
                : undefined,
            unitOverrides: run.unitOverrides,
          })
        }
      />
    );
  } else if (isCompare) {
    content = <CompareView ids={compareIds} />;
  } else {
    content = (
      <Tabs tabs={TABS} value={tab} onChange={(k) => setParam('tab', k === 'runs' ? '' : k)} ariaLabel="Prompt tests sections">
        {tab === 'runs' ? (
          <div className="space-y-4">
            <FilterBar canClear={runsCanClear(runFilters, isAdmin, defaultUser)} onClear={clearFilters}>
              {isAdmin && (
                <FilterField label="User" htmlFor={`${filterId}-user`} width="w-52">
                  <Select
                    id={`${filterId}-user`}
                    className="w-full text-sm"
                    value={runFilters.user}
                    // The picked profile may not be the new user's: back to All profiles.
                    onChange={(v) => patchUrl({ user: v, account: undefined })}
                    options={[
                      { value: RUNS_ALL_USERS, label: 'All users' },
                      ...teamMembers.map((u) => ({ value: u._id, label: u.name || u.email || u._id })),
                    ]}
                  />
                </FilterField>
              )}
              <FilterField label="Profile" htmlFor={`${filterId}-profile`} width="w-64">
                <Select
                  id={`${filterId}-profile`}
                  className="w-full text-sm"
                  value={accountFilter}
                  onChange={(v) => patchUrl({ account: v })}
                  options={[{ value: '', label: 'All profiles' }, ...profiles.map((p) => ({ value: p._id, label: p.name }))]}
                />
              </FilterField>
            </FilterBar>
            {selected.size > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="text-xs tabular-nums text-muted">{selected.size} selected</span>
                <Button variant="outline" size="sm" icon={<X className="h-4 w-4" aria-hidden />} onClick={() => setSelected(new Set())}>
                  Clear selection
                </Button>
                <Button
                  variant="accent"
                  size="sm"
                  icon={<GitCompareArrows className="h-4 w-4" aria-hidden />}
                  disabled={selected.size < 2}
                  onClick={() => navigate(`/resume/eval/compare?ids=${[...selected].join(',')}`)}
                >
                  {selected.size < 2 ? 'Pick one more run' : `Compare ${selected.size} runs`}
                </Button>
              </div>
            )}
            <RunsTable
              ref={tableRef}
              runs={runs}
              loading={loading}
              error={listError}
              onRetry={retryList}
              empty={empty}
              busy={!!data && !current}
              selected={selected}
              onToggle={toggleSelected}
              onDelete={(run) => void deleteRun(run)}
              onStop={(run) => void stopRun(run)}
            />
          </div>
        ) : (
          <JdLibrary />
        )}
      </Tabs>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prompt tests"
        backTo={runId || isCompare ? '/resume/eval' : undefined}
        action={
          <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => openNew(undefined)}>
            New eval
          </Button>
        }
      />
      {content}

      <NewEvalPanel
        open={showNew}
        onClose={() => setShowNew(false)}
        prefill={prefill}
        onStarted={(id) => {
          setShowNew(false);
          navigate(`/resume/eval/${id}`);
        }}
      />
      {confirmDialog}
    </div>
  );
}
