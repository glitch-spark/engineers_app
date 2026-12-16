import { useEffect, useId, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Copy, Download, MessageSquare, RefreshCw, Trash2 } from 'lucide-react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import type { ResumeJob, ResumeJobStatus, ResumeJobStep, ResumeSaveResult } from '../api/endpoints';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import { formatDateTime } from '../lib/dates';
import { archivedLabel, filterProfiles } from '../lib/profileArchive';
import { useUrlFilters } from '../lib/useUrlFilters';
import {
  GENERATED_CLEAR_KEYS, GENERATED_URL_DEFAULTS, generatedCanClear, generatedListParams, parseGeneratedValues,
  type GeneratedKey,
} from '../lib/generatedFilters';
import ResumeTabs from '../components/ResumeTabs';
import { TailoredScore } from '../components/jobApplies/Suggestions';
import ErrorDetails from '../components/jobApplies/ErrorDetails';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import SidePanel from '../components/SidePanel';
import Select from '../components/Select';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import SearchFilter from '../components/filters/SearchFilter';
import Pagination from '../components/Pagination';
import { EmptyState, LoadingState, TableStateRow } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { AnswersSection, AskForm, CoverLetterSection, LlmProviderBadge } from '../components/interview/ApplicationQuestions';
import { formatUsd } from '../lib/modelCost';
import { useAuth } from '../auth/useAuth';
import { safeHref } from '../lib/safeHref';

const STEP_LABEL: Record<ResumeJobStep, string> = {
  queued: 'Queued',
  generating_resume: 'Drafting resume',
  rendering_pdf: 'Rendering PDF',
  uploading: 'Saving',
  generating_answers: 'Writing answers',
  done: 'Done',
};

const STATUS_BADGE: Record<ResumeJobStatus, string> = {
  queued: 'badge-neutral',
  in_progress: 'badge-info',
  completed: 'badge-success',
  failed: 'badge-danger',
};

const STATUS_LABEL: Record<ResumeJobStatus, string> = {
  queued: 'Queued',
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
};

const COLUMNS = 12;
const EMPTY_JOBS: ResumeJob[] = [];

const isInFlight = (j: Pick<ResumeJob, 'status'>) => j.status === 'queued' || j.status === 'in_progress';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Backend timestamps are naive UTC ("2026-12-11T09:57:58.553"): read them as UTC, not as local time. */
function utc(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** One page of the list, tagged with the query it answers and when it arrived (see the auto-download effect). */
type ListPage = { jobs: ResumeJob[]; pagination: api.Pagination; key: string; fetchedAt: number };

/** The toast for a download of several resumes: what was saved where, and what failed. */
function reportBulkSave(r: ResumeSaveResult, total: number) {
  if (r.mode === 'cancelled') return;
  if (r.mode === 'zip') {
    notify.success(`Downloaded ${plural(r.count, 'resume')} as a zip`);
    return;
  }
  if (r.failed === 0) notify.success(`Saved ${plural(r.saved, 'resume')} to ${r.folder}/`);
  else if (r.saved === 0) notify.error(r.error, `Couldn't save the resumes to ${r.folder}/`);
  else notify.warn(`Saved ${r.saved} of ${plural(total, 'resume')} to ${r.folder}/ — ${r.failed} failed`);
}

export default function GeneratedResumesPage() {
  const { user } = useAuth();
  const [panelJob, setPanelJob] = useState<ResumeJob | null>(null);
  const [panelDirty, setPanelDirty] = useState(false);
  // ?job=<id> (from Job Applies' Q&A link): open that resume's drawer at once, and fill it when it arrives.
  const [searchParams, setSearchParams] = useSearchParams();
  const deepJob = searchParams.get('job');
  const [deepLoading, setDeepLoading] = useState(false);
  // Only `job` goes: the filters live in the same query string and must survive.
  const dropJobParam = () =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('job');
      return next;
    }, { replace: true });
  useEffect(() => {
    if (!deepJob) return;
    let cancelled = false;
    setDeepLoading(true);
    api
      .getResumeJob(deepJob)
      .then((job) => {
        if (cancelled) return;
        setPanelJob(job);
        setDeepLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setDeepLoading(false);
        notify.error(new Error("That resume isn't available"), "That resume isn't available");
        dropJobParam();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dropJobParam only wraps setSearchParams
  }, [deepJob, setSearchParams]);
  // Closing the drawer drops ?job= so a reload doesn't reopen it (and a fetch still on its way is ignored).
  const closePanel = () => {
    setPanelJob(null);
    setDeepLoading(false);
    if (searchParams.has('job')) dropJobParam();
  };

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [announcement, setAnnouncement] = useState('');
  const filterId = useId();
  const tableRef = useRef<HTMLDivElement>(null);

  // Filters live in the URL (`job` is the drawer's deep link and stays out of them).
  const [urlValues, patchUrl] = useUrlFilters(GENERATED_URL_DEFAULTS);
  const parsed = useMemo(() => parseGeneratedValues(urlValues), [urlValues]);

  const { data: accountsData } = useSWR('generated-accounts-lookup', () => api.lookupAccounts());
  const profileOptions = useMemo(() => {
    const own = (accountsData?.accounts ?? []).filter(
      (a) => a.createdBy && user?.id && a.createdBy === user.id,
    );
    return [
      { value: '', label: 'All profiles' },
      ...filterProfiles(own).map((a) => ({ value: a._id, label: archivedLabel(a.name, a.archived) })),
    ];
  }, [accountsData, user?.id]);

  // A profile in the URL that isn't one of yours (a stale or edited link) is ignored once the list is known.
  const profileKnown = !parsed.profile || !accountsData || profileOptions.some((o) => o.value === parsed.profile);
  const filters = useMemo(() => (profileKnown ? parsed : { ...parsed, profile: '' }), [parsed, profileKnown]);
  const canClear = generatedCanClear(filters);
  const clearFilters = () =>
    patchUrl(Object.fromEntries(GENERATED_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<GeneratedKey, string>>);

  // The page keeps its rows while another page or filter loads (keepPreviousData), and polls only while a resume on
  // it is still being generated.
  const listKey = useMemo(
    () => ['resume-jobs-page', filters.page, filters.size, filters.profile, filters.company.trim(), filters.q.trim()] as const,
    [filters],
  );
  const keyId = JSON.stringify(listKey);
  const { data, error, mutate } = useSWR<ListPage>(
    listKey,
    async () => ({ ...(await api.listResumeJobs(generatedListParams(filters))), key: keyId, fetchedAt: Date.now() }),
    { keepPreviousData: true, refreshInterval: (latest) => (latest?.jobs.some(isInFlight) ? 3000 : 0) },
  );
  const current = data?.key === keyId;
  /** Another page or filter is on its way; the rows on screen are the previous ones. */
  const switching = !!data && !current;
  /** The request for this page failed: an error replaces the rows (and the pager, which would describe them). */
  const failed = !!error && !current;
  const jobs = data && !failed ? data.jobs : EMPTY_JOBS;
  const polling = current && jobs.some(isInFlight);

  // A page beyond the end (its last resume was deleted): show the last page that has rows.
  useEffect(() => {
    if (!current || !data || data.jobs.length > 0 || filters.page <= 1) return;
    const last = Math.max(1, data.pagination.totalPages);
    if (last < filters.page) patchUrl({ page: last > 1 ? String(last) : undefined });
  }, [current, data, filters.page, patchUrl]);

  const { run: refresh, pending: refreshing } = useAsyncAction(() => mutate(), { error: "Couldn't refresh the list" });

  // Keep the panel's job in sync with the latest poll so newly-added screening pairs (from the Ask POST or background
  // polling) refresh into the open panel.
  useEffect(() => {
    if (!panelJob) return;
    const fresh = jobs.find((j) => j._id === panelJob._id);
    if (fresh && fresh !== panelJob) setPanelJob(fresh);
  }, [jobs, panelJob]);
  // A drawer opened from a Job Applies link may show a resume that isn't on this list page, so the list refresh
  // alone won't update it: fetch it directly too.
  const panelId = panelJob?._id;
  const panelOffPage = !!panelId && !jobs.some((j) => j._id === panelId);
  const refreshPanel = () => {
    void mutate();
    if (!panelId || !panelOffPage) return;
    api
      .getResumeJob(panelId)
      .then((fresh) => setPanelJob((cur) => (cur?._id === panelId ? fresh : cur)))
      .catch(() => {});
  };

  // Auto-download resumes that finish while this page is open, and only those: a resume counts once this visit has
  // seen it queued or running in a list it fetched itself, then sees it completed. Resumes that were already done
  // when the page opened, or that show up done after a page or filter change, are never downloaded (a list cached
  // by an earlier visit is ignored for the same reason).
  const [visitStart] = useState(() => Date.now());
  const runningSeen = useRef(new Set<string>());
  useEffect(() => {
    if (!data || data.fetchedAt < visitStart) return;
    const running = runningSeen.current;
    const messages: string[] = [];
    const toSave: ResumeJob[] = [];
    for (const j of data.jobs) {
      if (isInFlight(j)) {
        running.add(j._id);
        continue;
      }
      if (!running.delete(j._id)) continue;
      if (j.status === 'completed') {
        // Job Applies tailors in batches; those are downloaded from the Job Applies table, not here.
        const auto = !!j.hasPdf && j.source !== 'job_applies';
        messages.push(`${j.companyName} resume completed${auto ? ', downloading' : ''}.`);
        if (auto) toSave.push(j);
      } else if (j.status === 'failed') {
        messages.push(`${j.companyName} resume failed.`);
      }
    }
    // Polite live region: background job transitions are otherwise silent.
    if (messages.length) setAnnouncement(messages.join(' '));
    if (toSave.length) {
      // No click behind this: it writes into the folder picked earlier, or downloads a zip; it never opens the picker.
      api
        .saveResumeJobs(toSave, { interactive: false })
        .then((r) => {
          if (r.mode === 'folder' && r.failed > 0) notify.error(r.error, `Couldn't download ${plural(r.failed, 'finished resume')}`);
        })
        .catch((err) => notify.error(err, `Couldn't download ${plural(toSave.length, 'finished resume')}`));
    }
  }, [data, visitStart]);

  // Selection helpers — only completed-with-pdf rows are selectable.
  const selectableIds = useMemo(
    () => jobs.filter((j) => j.status === 'completed' && j.hasPdf).map((j) => j._id),
    [jobs],
  );
  const allChecked = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const someChecked = selected.size > 0;

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(selectableIds) : new Set());
  }

  function toggleOne(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  // Drop selection IDs no longer in the visible page (stale).
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => selectableIds.includes(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableIds]);

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const { run: downloadSelected, pending: bulkDownloading } = useAsyncAction(
    async () => {
      const targets = jobs.filter((j) => selected.has(j._id));
      if (targets.length === 0) return;
      setProgress({ done: 0, total: targets.length });
      try {
        reportBulkSave(await api.saveResumeJobs(targets, { onProgress: (done, total) => setProgress({ done, total }) }), targets.length);
      } finally {
        setProgress(null);
      }
    },
    { error: "Couldn't download the resumes" },
  );

  const [confirm, confirmDialog] = useConfirmDialog();
  /** After a delete: the row whose action takes the focus once the deleted row has left the list. */
  const focusAfterDelete = useRef<{ removed: string; next?: string } | null>(null);
  useEffect(() => {
    const pending = focusAfterDelete.current;
    if (!pending || jobs.some((j) => j._id === pending.removed)) return;
    focusAfterDelete.current = null;
    const next = pending.next
      ? tableRef.current?.querySelector<HTMLElement>(`[data-job-id="${pending.next}"] [data-row-delete]`)
      : null;
    next?.focus();
    // No next row, or its Delete is disabled (still running): the list itself.
    if (!next || document.activeElement !== next) tableRef.current?.focus();
  }, [jobs]);

  async function deleteJob(job: ResumeJob) {
    // 409: an interview links to this resume; the server names it and the second question asks again.
    const answer: { linked?: string } = {};
    const ok = await confirm({
      title: 'Delete this resume?',
      body: `${job.companyName} for ${job.profileName}: its PDF, cover letter and screening answers are deleted.`,
      confirmLabel: 'Delete resume',
      action: async () => {
        try {
          await api.deleteResumeJob(job._id);
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) answer.linked = err.message;
          else throw err;
        }
      },
    });
    if (!ok) return;
    if (answer.linked) {
      const forced = await confirm({
        title: 'Resume linked to an interview',
        body: answer.linked,
        confirmLabel: 'Delete anyway',
        busyLabel: 'Deleting…',
        action: () => api.deleteResumeJob(job._id, true),
      });
      if (!forced) return;
    }
    const ids = jobs.map((j) => j._id);
    const at = ids.indexOf(job._id);
    focusAfterDelete.current = { removed: job._id, next: ids[at + 1] ?? ids[at - 1] };
    notify.success('Resume deleted');
    if (panelJob?._id === job._id) closePanel();
    await mutate();
  }

  const status = progress
    ? `Saving ${progress.done} of ${progress.total}…`
    : someChecked
      ? `${selected.size} selected`
      : 'Select rows for bulk actions';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Generated resumes"
        action={
          <div className="flex items-center gap-3">
            {polling && (
              <span className="inline-flex items-center gap-1.5 text-xs text-sky-700 dark:text-sky-400">
                <Spinner size="xs" /> Live
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className="h-4 w-4" aria-hidden />}
              busy={refreshing}
              busyLabel="Refreshing…"
              onClick={() => void refresh()}
            >
              Refresh
            </Button>
          </div>
        }
      />
      <ResumeTabs />
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>

      <FilterBar canClear={canClear} onClear={clearFilters}>
        <FilterField label="Profile" htmlFor={`${filterId}-profile`} width="w-56">
          <Select
            id={`${filterId}-profile`}
            className="w-full text-sm"
            value={filters.profile}
            onChange={(v) => patchUrl({ profile: v })}
            options={profileOptions}
          />
        </FilterField>
        <SearchFilter
          label="Company"
          value={filters.company}
          onChange={(company) => patchUrl({ company })}
          placeholder="Company name"
          width="w-56"
        />
        <SearchFilter
          label="Job description"
          value={filters.q}
          onChange={(q) => patchUrl({ q })}
          placeholder="Search job descriptions…"
          description="Separate words with spaces; every word must match."
        />
      </FilterBar>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <SaveFolderStatus />
        <span role="status" className="text-xs text-muted tabular-nums">{status}</span>
        <Button
          variant="outline"
          size="sm"
          icon={<Download className="h-4 w-4" aria-hidden />}
          onClick={() => void downloadSelected()}
          disabled={!someChecked}
          busy={bulkDownloading}
          busyLabel={progress ? `Saving ${progress.done} of ${progress.total}…` : 'Downloading…'}
        >
          Download {someChecked ? `(${selected.size})` : 'selected'}
        </Button>
      </div>

      <div
        ref={tableRef}
        role="region"
        aria-label="Generated resumes"
        tabIndex={-1}
        aria-busy={switching || undefined}
        className="table-wrap refresh-region focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400"
      >
        <table className="min-w-full text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className="w-8 px-3 py-2 font-medium">
                <input
                  type="checkbox"
                  checked={allChecked}
                  disabled={selectableIds.length === 0}
                  onChange={(e) => toggleAll(e.target.checked)}
                  aria-label="Select all completed resumes on this page"
                />
              </th>
              <th scope="col" className="px-3 py-2 font-medium">Profile</th>
              <th scope="col" className="px-3 py-2 font-medium">Company</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium" title="ATS match score vs the job (Auto apply job or pasted JD), scored as in Auto apply">
                Score<span className="sr-only"> (ATS match against the job)</span>
              </th>
              <th scope="col" className="px-3 py-2 font-medium">LLM</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Time</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Tokens</th>
              <th scope="col" className="px-3 py-2 font-medium">File</th>
              <th scope="col" className="px-3 py-2 font-medium">Created</th>
              <th scope="col" className="px-3 py-2 font-medium">Generated</th>
              <th
                scope="col"
                className="border-l border-zinc-200/80 bg-zinc-50 px-3 py-2 text-right font-medium dark:border-zinc-700/30 dark:bg-zinc-900 sm:sticky sm:right-0 sm:z-10"
              >
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="row-divider">
            {data && !failed && !(switching && jobs.length === 0) ? (
              jobs.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS}>
                    {canClear ? (
                      <EmptyState
                        compact
                        title="No resumes match these filters"
                        description="Try another profile, company or search words."
                        action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                      />
                    ) : (
                      <EmptyState
                        compact
                        title="No resumes yet"
                        description="Generate one on Tailor resume, or tailor one from the Job pipeline."
                        action={<Link to="/resume" className="btn btn-sm">Generate a resume</Link>}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <JobRow
                    key={job._id}
                    job={job}
                    onOpen={() => setPanelJob(job)}
                    onChanged={() => void mutate()}
                    onDelete={() => void deleteJob(job)}
                    selected={selected.has(job._id)}
                    selectable={job.status === 'completed' && !!job.hasPdf}
                    onSelect={(checked) => toggleOne(job._id, checked)}
                  />
                ))
              )
            ) : (
              <TableStateRow
                colSpan={COLUMNS}
                loading={!error}
                error={error}
                onRetry={() => void mutate()}
                errorTitle="Couldn't load your generated resumes"
                skeletonRows={5}
              />
            )}
          </tbody>
        </table>
      </div>

      {!failed && (
        <Pagination
          info={data?.pagination}
          loading={switching}
          onPage={(page) => patchUrl({ page: String(page) })}
          pageSize={filters.size}
          onPageSize={(size) => patchUrl({ size: String(size) })}
          label="Generated resumes pagination"
        />
      )}

      <SidePanel
        open={!!panelJob || deepLoading}
        onClose={closePanel}
        title={panelJob?.companyName ?? 'Screening Q&A'}
        subtitle={panelJob ? <ScreeningSubtitle job={panelJob} /> : undefined}
        dirty={panelDirty}
        footer={
          panelJob ? (
            <div className="w-full">
              <AskForm job={panelJob} onChanged={refreshPanel} onDirty={setPanelDirty} />
            </div>
          ) : undefined
        }
      >
        {panelJob ? <ScreeningDetails job={panelJob} onChanged={refreshPanel} /> : <LoadingState label="Loading the resume…" />}
      </SidePanel>
      {confirmDialog}
    </div>
  );
}

function JobRow({
  job,
  onOpen,
  onChanged,
  onDelete,
  selected,
  selectable,
  onSelect,
}: {
  job: ResumeJob;
  onOpen: () => void;
  onChanged: () => void;
  onDelete: () => void;
  selected: boolean;
  selectable: boolean;
  onSelect: (checked: boolean) => void;
}) {
  const created = utc(job.createdAt);
  const generated = utc(job.completedAt);
  const elapsed = job.executionMs != null ? `${(job.executionMs / 1000).toFixed(1)}s` : '—';
  const inFlight = isInFlight(job);
  const answers = job.screeningPairs?.length ?? 0;
  const isFailed = job.status === 'failed';
  const fileName = job.pdfFilename?.split('/').pop();

  const { run: download, pending: downloading } = useAsyncAction(
    async () => {
      const r = await api.saveResumeJobs([job]);
      if (r.mode !== 'folder') return; // a zip shows in the browser's downloads; a cancelled picker says nothing
      if (r.saved > 0) notify.success(`Saved to ${r.folder}/${r.paths[0]}`);
      else notify.error(r.error, "Couldn't download the resume");
    },
    { error: "Couldn't download the resume" },
  );
  const { run: retry, pending: retrying } = useAsyncAction(() => api.retryResumeJob(job._id), {
    success: 'Retry queued',
    error: "Couldn't retry the resume",
    onSuccess: onChanged,
  });

  return (
    // The profile name is a real button stretched over the row by its ::after, so a click anywhere on the row opens the
    // screening drawer; the checkbox, links and actions sit above it (relative z-10).
    <tr data-job-id={job._id} className="table-row group reveal-scope relative">
      <td className="px-3 py-2">
        <input
          className="relative z-10"
          type="checkbox"
          checked={selected}
          disabled={!selectable}
          onChange={(e) => onSelect(e.target.checked)}
          aria-label={`Select ${job.companyName} for ${job.profileName}`}
          title={selectable ? 'Select for bulk download' : 'Not selectable until completed'}
        />
      </td>
      <td className="max-w-[140px] px-3 py-2 text-strong" title={job.profileName}>
        <button
          type="button"
          onClick={onOpen}
          className="block max-w-full cursor-pointer truncate text-left outline-none reveal-on-focus after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400"
        >
          {job.profileName}
          <span className="sr-only">, open screening Q&amp;A for {job.companyName}</span>
        </button>
      </td>
      <td className="max-w-[200px] px-3 py-2 text-strong" title={job.jobUrl || job.companyName}>
        <div className="truncate reveal-on-focus">
          {safeHref(job.jobUrl) ? (
            <a href={safeHref(job.jobUrl)} target="_blank" rel="noreferrer" className="link relative z-10">
              {job.companyName}
            </a>
          ) : (
            job.companyName
          )}
        </div>
        {job.matchSnippet && (
          <div className="mt-0.5 line-clamp-2 text-xs italic text-muted reveal-on-focus" title={job.matchSnippet}>
            {job.matchSnippet}
          </div>
        )}
      </td>
      <td className="px-3 py-2">
        <span className={`${STATUS_BADGE[job.status]} gap-1`}>
          {inFlight && <Spinner size="xs" />}
          {STATUS_LABEL[job.status]}
        </span>
        {inFlight && <div className="mt-0.5 text-xs text-muted">{STEP_LABEL[job.step]}…</div>}
        {isFailed && (
          <ErrorDetails className="relative z-10 mt-0.5 max-w-[220px]" message="Couldn't generate this resume. Retry it." details={job.errorMessage} />
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2">
        {job.matchScore ? <TailoredScore m={job.matchScore} /> : <span className="text-faint">—</span>}
      </td>
      <td className="px-3 py-2">
        {job.fixedFrom ? (
          // A Job Applies fixed-resume fork: no model ran, the uploaded resume was copied for the job.
          <span className="badge-success" title="Fixed resume: the best uploaded resume, copied for this job by Auto apply">
            Fixed
          </span>
        ) : (
          <LlmProviderBadge
            provider={job.resumeLlmProvider}
            model={job.resumeLlmModel}
            fallbackUsed={job.resumeLlmFallbackUsed}
          />
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums text-muted">{elapsed}</td>
      <td
        className="whitespace-nowrap px-3 py-2 text-right text-xs tabular-nums text-muted"
        title={
          job.inputTokens != null || job.outputTokens != null || job.reasoningTokens != null
            ? `input ${job.inputTokens ?? 0} · output ${job.outputTokens ?? 0} · reasoning ${job.reasoningTokens ?? 0}` +
              (job.estimatedCostUsd != null ? ` · est. cost ${formatUsd(job.estimatedCostUsd)}` : '')
            : 'No usage recorded'
        }
      >
        {job.inputTokens != null || job.outputTokens != null
          ? `${(job.inputTokens ?? 0).toLocaleString()} / ${(job.outputTokens ?? 0).toLocaleString()}`
          : '—'}
        {job.estimatedCostUsd != null && <div className="text-xs text-faint">{formatUsd(job.estimatedCostUsd)}</div>}
      </td>
      <td className="min-w-[8rem] max-w-[12rem] px-3 py-2 text-xs">
        {/* The whole name, wrapped anywhere (file names have no spaces), never cut off. */}
        {fileName ? <span className="font-mono text-body [overflow-wrap:anywhere]">{fileName}</span> : <span className="text-faint">—</span>}
      </td>
      <td className="w-28 px-3 py-2 text-xs text-muted">
        {created ? <time dateTime={created.toISOString()}>{formatDateTime(created)}</time> : '—'}
      </td>
      <td className="w-28 px-3 py-2 text-xs text-muted">
        {generated ? <time dateTime={generated.toISOString()}>{formatDateTime(generated)}</time> : '—'}
      </td>
      <td
        className="relative z-10 border-l border-zinc-200/80 bg-white px-3 py-2 text-right group-hover:bg-zinc-50 dark:border-zinc-700/30 dark:bg-zinc-950 dark:group-hover:bg-zinc-900 sm:sticky sm:right-0"
      >
        {/* Fixed slots, so the buttons line up from row to row whichever ones a row needs. */}
        <div className="inline-flex justify-end gap-1">
          {isFailed ? (
            <Button
              variant="icon"
              icon={<RefreshCw className="h-4 w-4" aria-hidden />}
              busy={retrying}
              onClick={() => void retry()}
              title="Retry generation"
              aria-label={`Retry the ${job.companyName} resume`}
            />
          ) : (
            <span className="inline-block w-7" aria-hidden />
          )}
          <Button
            variant="icon"
            icon={<Download className="h-4 w-4" aria-hidden />}
            busy={downloading}
            onClick={() => void download()}
            disabled={job.status !== 'completed'}
            className={job.status === 'completed' ? '' : 'invisible'}
            title={job.hasPdf ? 'Download PDF' : 'PDF missing — try anyway'}
            aria-label={`Download PDF for ${job.companyName}${job.hasPdf ? '' : ' (PDF missing, try anyway)'}`}
          />
          <button
            type="button"
            onClick={onOpen}
            className="btn-icon relative"
            title="Open screening Q&A"
            aria-label={`Open screening Q&A for ${job.companyName}${answers ? ` (${plural(answers, 'answer')})` : ''}`}
          >
            <MessageSquare className="h-4 w-4" aria-hidden />
            {answers > 0 && (
              <span
                aria-hidden
                className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-900 px-1 text-micro font-semibold leading-none text-white dark:bg-zinc-100 dark:text-zinc-900"
              >
                {answers}
              </span>
            )}
          </button>
          <Button
            variant="icon"
            data-row-delete=""
            icon={<Trash2 className="h-4 w-4" aria-hidden />}
            onClick={onDelete}
            disabled={inFlight}
            title={inFlight ? 'Cannot delete while running' : 'Delete'}
            aria-label={`Delete the ${job.companyName} resume${inFlight ? ' (cannot delete while running)' : ''}`}
          />
        </div>
      </td>
    </tr>
  );
}

/** Under the drawer's title: what it is, the profile, where the resume came from, and the model of the last answers. */
function ScreeningSubtitle({ job }: { job: ResumeJob }) {
  return (
    <div className="space-y-1">
      <p>
        Screening Q&amp;A · <span className="font-medium text-body">{job.profileName}</span>
      </p>
      {(job.source === 'job_applies' || job.screeningLlmProvider) && (
        <div className="flex flex-wrap items-center gap-2">
          {job.source === 'job_applies' &&
            (job.jobsDay ? (
              <Link
                to={`/jobs/days/${job.jobsDay}`}
                className="badge-neutral shrink-0 gap-1 hover:underline"
                title="Open the Jobs page day this resume was tailored on"
              >
                From Jobs: {job.jobsDay}<span aria-hidden>↗</span>
              </Link>
            ) : job.jobApplyRunId ? (
              <Link
                to={`/job-applies/${job.jobApplyRunId}`}
                className="badge-neutral max-w-[220px] shrink-0 gap-1 hover:underline"
                title={`Open the Auto apply run this resume was tailored in: ${job.jobApplyRunName}`}
              >
                <span className="truncate">From run: {job.jobApplyRunName}</span>
                <span aria-hidden>↗</span>
              </Link>
            ) : (
              <span className="badge-neutral shrink-0">From an Auto apply run</span>
            ))}
          {job.screeningLlmProvider && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs text-muted">Last Q&amp;A:</span>
              <LlmProviderBadge
                provider={job.screeningLlmProvider}
                model={job.screeningLlmModel}
                fallbackUsed={job.screeningLlmFallbackUsed}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The drawer's body: why a fallback model ran, the job description, the cover letter and the answers. */
function ScreeningDetails({ job, onChanged }: { job: ResumeJob; onChanged: () => void }) {
  const [jdCopied, setJdCopied] = useState(false);
  useEffect(() => {
    if (!jdCopied) return;
    const t = window.setTimeout(() => setJdCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [jdCopied]);

  async function copyJobDescription() {
    if (!job.jobDescription) return;
    try {
      await navigator.clipboard.writeText(job.jobDescription);
      setJdCopied(true);
      notify.success('Job description copied');
    } catch (err) {
      notify.error(err, "Couldn't copy the job description");
    }
  }

  return (
    <div className="space-y-5">
      {(job.resumeLlmFallbackReason || job.screeningLlmFallbackReason) && (
        <div className="banner-warning space-y-1.5 p-3 text-xs">
          <p className="font-semibold">A backup model was used</p>
          <p>
            The first model couldn't finish the {job.resumeLlmFallbackReason ? 'resume' : ''}
            {job.resumeLlmFallbackReason && job.screeningLlmFallbackReason ? ' and the ' : ''}
            {job.screeningLlmFallbackReason ? 'screening answers' : ''}, so another model wrote {job.resumeLlmFallbackReason && job.screeningLlmFallbackReason ? 'them' : 'it'}.
          </p>
          <details>
            <summary className="cursor-pointer font-medium">Details</summary>
            {job.resumeLlmFallbackReason && (
              <p className="mt-1 font-mono leading-snug [overflow-wrap:anywhere]">
                <span className="font-sans font-medium">Resume:</span> {job.resumeLlmFallbackReason}
              </p>
            )}
            {job.screeningLlmFallbackReason && (
              <p className="mt-1 font-mono leading-snug [overflow-wrap:anywhere]">
                <span className="font-sans font-medium">Screening:</span> {job.screeningLlmFallbackReason}
              </p>
            )}
          </details>
        </div>
      )}

      <section className="space-y-2">
        {job.jobDescription ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer text-sm font-medium text-body">Job description</summary>
                <pre className="code-block mt-2 max-h-72 overscroll-contain text-body">{job.jobDescription}</pre>
              </details>
            </div>
            <Button
              variant="outline"
              size="sm"
              icon={jdCopied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              onClick={() => void copyJobDescription()}
            >
              {jdCopied ? 'Copied' : 'Copy job description'}
            </Button>
          </>
        ) : (
          <p className="hint">No job description was stored with this resume.</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="card-title">Cover letter</h3>
        <CoverLetterSection job={job} onChanged={onChanged} showProvider />
      </section>

      <AnswersSection job={job} />
    </div>
  );
}

/** Where downloads go when the browser can write into a folder: the folder picked this session, kept up to date. */
function SaveFolderStatus() {
  const [state, setState] = useState<{ supported: boolean; name: string | null; forget: () => void } | null>(null);
  useEffect(() => {
    let alive = true;
    let off = () => {};
    void import('../lib/downloadDir').then((m) => {
      if (!alive) return;
      const read = () => setState({ supported: m.isFsaSupported(), name: m.cachedDirName(), forget: m.resetDownloadDir });
      read();
      off = m.subscribeDownloadDir(read);
    });
    return () => {
      alive = false;
      off();
    };
  }, []);
  if (!state?.supported) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      {state.name ? (
        <>
          Saving to <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-body dark:bg-zinc-800">{state.name}/</code>
          <button type="button" onClick={state.forget} className="link-inline">
            Forget folder
          </button>
        </>
      ) : (
        'The first download asks for a folder'
      )}
    </span>
  );
}
