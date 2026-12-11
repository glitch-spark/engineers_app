import { useEffect, useId, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Loader2,
  RefreshCw,
  Download,
  Trash2,
  MessageSquare,
  X,
} from 'lucide-react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import type { ResumeJob, ResumeJobStatus, ResumeJobStep } from '../api/endpoints';
import { notify } from '../lib/notify';
import { archivedLabel, filterProfiles } from '../lib/profileArchive';
import { useDialog } from '../lib/useDialog';
import { useUrlFilters } from '../lib/useUrlFilters';
import {
  GENERATED_CLEAR_KEYS, GENERATED_URL_DEFAULTS, generatedCanClear, generatedFetchPriority, generatedListParams, generatedRefreshMs, parseGeneratedValues,
  type GeneratedKey,
} from '../lib/generatedFilters';
import ResumeTabs from '../components/ResumeTabs';
import { TailoredScore } from '../components/jobApplies/Suggestions';
import PageHeader from '../components/PageHeader';
import ConfirmDialog from '../components/ConfirmDialog';
import Select from '../components/Select';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import SearchFilter from '../components/filters/SearchFilter';
import Pagination from '../components/Pagination';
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
  queued: 'bg-zinc-100 dark:bg-zinc-800 text-body border-zinc-200 dark:border-zinc-700',
  in_progress: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
  completed: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800',
  failed: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
};

const STATUS_LABEL: Record<ResumeJobStatus, string> = {
  queued: 'Queued',
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
};

const EMPTY_JOBS: ResumeJob[] = [];

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

const SHORT_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

/** "Oct 3, 9:20 PM": compact so the table fits; the full timestamp is in the tooltip. */
function shortDate(d: Date | null): string {
  return d ? d.toLocaleString(undefined, SHORT_DATE) : '—';
}


export default function GeneratedResumesPage() {
  const { user } = useAuth();
  const [panelJob, setPanelJob] = useState<ResumeJob | null>(null);
  // ?job=<id> (from Job Applies' Q&A link): open that resume's drawer.
  const [searchParams, setSearchParams] = useSearchParams();
  const deepJob = searchParams.get('job');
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
    api
      .getResumeJob(deepJob)
      .then((job) => !cancelled && setPanelJob(job))
      .catch(() => {
        if (cancelled) return;
        notify.error(new Error("That resume isn't available"), "That resume isn't available");
        dropJobParam();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dropJobParam only wraps setSearchParams
  }, [deepJob, setSearchParams]);
  // Closing the drawer (open -> closed) drops ?job= so a reload doesn't reopen it.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !panelJob && searchParams.has('job')) dropJobParam();
    wasOpen.current = !!panelJob;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dropJobParam only wraps setSearchParams
  }, [panelJob, searchParams, setSearchParams]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const filterId = useId();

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

  const listKey = ['resume-jobs-page', filters.page, filters.size, filters.profile, filters.company.trim(), filters.q.trim()] as const;
  const lastListKey = useRef<string | null>(null);
  const { data, mutate, isLoading } = useSWR(
    listKey,
    () => {
      // The same key again is a timed refresh: low priority, so it doesn't queue ahead of what the user just did.
      const key = JSON.stringify(listKey);
      const priority = generatedFetchPriority(lastListKey.current, key);
      lastListKey.current = key;
      return api.listResumeJobs(generatedListParams(filters), { priority });
    },
    // 3 s while something is queued or running, 30 s when idle: each refresh re-runs the search over the user's resumes.
    { refreshInterval: (latest) => generatedRefreshMs(latest?.jobs) },
  );

  const jobs = useMemo(() => data?.jobs ?? EMPTY_JOBS, [data?.jobs]);
  const pagination = data?.pagination;

  // Keep the panel's job in sync with the latest poll so newly-added
  // screening pairs (from the Ask POST or background polling) refresh
  // into the open panel.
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
  const polling = jobs.some((j) => j.status === 'queued' || j.status === 'in_progress');

  // Auto-download newly-completed jobs (only newly-transitioned).
  const seenRef = useRef<Set<string>>(new Set());
  const initRef = useRef(false);
  useEffect(() => {
    if (!data) return;
    const seen = seenRef.current;
    if (!initRef.current) {
      for (const j of data.jobs) {
        if (j.status === 'completed' || j.status === 'failed') seen.add(j._id);
      }
      initRef.current = true;
      return;
    }
    const messages: string[] = [];
    for (const j of data.jobs) {
      if (j.status === 'completed' && !seen.has(j._id)) {
        seen.add(j._id);
        // Job Applies tailors in batches; those are downloaded from the Job Applies table, not here.
        const autoDownload = j.hasPdf && j.source !== 'job_applies';
        messages.push(`${j.companyName} resume completed${autoDownload ? ', downloading' : ''}.`);
        if (autoDownload) {
          api.downloadResumeJob(j).catch((err) =>
            notify.error(err, `Auto-download failed for ${j.companyName}`)
          );
        }
      } else if (j.status === 'failed') {
        if (!seen.has(j._id)) messages.push(`${j.companyName} resume failed.`);
        seen.add(j._id);
      }
    }
    // Polite live region: background job transitions are otherwise silent.
    if (messages.length) setAnnouncement(messages.join(' '));
  }, [data]);

  // Selection helpers — only completed-with-pdf rows are selectable.
  const selectableIds = useMemo(
    () => jobs.filter((j) => j.status === 'completed' && j.hasPdf).map((j) => j._id),
    [jobs],
  );
  const allChecked = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const someChecked = selected.size > 0;

  function toggleAll(checked: boolean) {
    if (checked) {
      setSelected(new Set(selectableIds));
    } else {
      setSelected(new Set());
    }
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
      const next = new Set<string>();
      for (const id of prev) if (selectableIds.includes(id)) next.add(id);
      return setsEqual(prev, next) ? prev : next;
    });
  }, [selectableIds]);

  async function downloadSelected() {
    const targetIds = jobs.filter((j) => selected.has(j._id)).map((j) => j._id);
    if (targetIds.length === 0) return;
    setBulkDownloading(true);
    try {
      await api.bulkDownloadResumeJobs(targetIds);
      notify.success(`Downloaded ${targetIds.length} resume${targetIds.length === 1 ? '' : 's'} as zip`);
    } catch (err) {
      notify.error(err, 'Bulk download failed');
    } finally {
      setBulkDownloading(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Generated resumes"
        action={
          <div className="flex items-center gap-3">
            {polling && (
              <span className="inline-flex items-center gap-1 text-xs text-blue-600">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden /> Live
              </span>
            )}
            <button
              type="button"
              onClick={() => mutate()}
              className="link-inline text-xs text-muted hover:text-sky-600 dark:hover:text-sky-400"
            >
              <RefreshCw className="w-3 h-3" aria-hidden /> Refresh
            </button>
          </div>
        }
      />
      <ResumeTabs />
      <div role="status" aria-live="polite" className="sr-only">{announcement}</div>

      <FilterBar
        canClear={canClear}
        onClear={() => patchUrl(Object.fromEntries(GENERATED_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<GeneratedKey, string>>)}
      >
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
          placeholder="Filter by company name"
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
        <span className="text-xs text-muted" aria-live="polite">
          {someChecked ? `${selected.size} selected` : 'Select rows for bulk actions'}
        </span>
        <button
          type="button"
          onClick={downloadSelected}
          disabled={!someChecked || bulkDownloading}
          className="btn btn-sm disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {bulkDownloading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}
          Download {someChecked ? `(${selected.size})` : 'selected'}
        </button>
      </div>

      <div className="table-wrap">
        {isLoading && jobs.length === 0 ? (
          <p role="status" className="p-6 text-sm text-muted flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading...
          </p>
        ) : jobs.length === 0 ? (
          <p className="p-6 text-sm text-muted">
            {canClear
              ? 'No resumes match the filters.'
              : 'No resumes yet. Generate one on Tailor resume, or tailor one from a Jobs day.'}
          </p>
        ) : (
          <table className="min-w-full text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-3 py-2 font-medium w-8">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={(e) => toggleAll(e.target.checked)}
                    aria-label="Select all"
                  />
                </th>
                <th className="px-3 py-2 font-medium">Profile</th>
                <th className="px-3 py-2 font-medium">Company</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium" title="ATS match score vs the job (Auto apply job or pasted JD), scored as in Auto apply">Score</th>
                <th className="px-3 py-2 font-medium">LLM</th>
                <th className="px-3 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Tokens</th>
                <th className="px-3 py-2 font-medium">File</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Created</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Generated</th>
                <th className="sticky right-0 z-10 bg-zinc-50 dark:bg-zinc-900/80 border-l border-zinc-200/80 dark:border-zinc-700/30 px-3 py-2 font-medium w-32 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="row-divider">
              {jobs.map((job) => (
                <JobRow
                  key={job._id}
                  job={job}
                  onOpen={() => setPanelJob(job)}
                  onChanged={mutate}
                  selected={selected.has(job._id)}
                  selectable={job.status === 'completed' && !!job.hasPdf}
                  onSelect={(checked) => toggleOne(job._id, checked)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Pagination
        info={pagination}
        onPage={(page) => patchUrl({ page: String(page) })}
        pageSize={filters.size}
        onPageSize={(size) => patchUrl({ size: String(size) })}
        label="Generated resumes pagination"
      />

      {panelJob && (
        <ScreeningPanel
          job={panelJob}
          onClose={() => setPanelJob(null)}
          onChanged={refreshPanel}
        />
      )}
    </div>
  );
}

function JobRow({
  job,
  onOpen,
  onChanged,
  selected,
  selectable,
  onSelect,
}: {
  job: ResumeJob;
  onOpen: () => void;
  onChanged: () => void;
  selected: boolean;
  selectable: boolean;
  onSelect: (checked: boolean) => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** The server's warning that an interview links to this resume, while asking to delete it anyway. */
  const [linkedWarning, setLinkedWarning] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const created = job.createdAt ? new Date(job.createdAt) : null;
  const generated = job.completedAt ? new Date(job.completedAt) : null;
  const elapsed = job.executionMs != null ? `${(job.executionMs / 1000).toFixed(1)}s` : '—';
  const inFlight = job.status === 'queued' || job.status === 'in_progress';
  const hasAnswers = job.screeningPairs && job.screeningPairs.length > 0;
  const isFailed = job.status === 'failed';
  const retryTitle = job.errorMessage
    ? `Retry: ${job.errorMessage}`
    : 'Retry generation';

  async function download() {
    setDownloading(true);
    try {
      await api.downloadResumeJob(job);
    } catch (err) {
      notify.error(err, 'Download failed');
    } finally {
      setDownloading(false);
    }
  }

  async function remove(force = false) {
    if (!force && !confirm('Delete this build?')) return;
    setDeleting(true);
    try {
      await api.deleteResumeJob(job._id, force);
      notify.success('Build deleted');
      setLinkedWarning(null);
      onChanged();
    } catch (err) {
      // 409: an interview links to this resume. Ask again, naming it.
      if (!force && err instanceof ApiError && err.status === 409) setLinkedWarning(err.message);
      else notify.error(err, 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function retry() {
    setRetrying(true);
    try {
      await api.retryResumeJob(job._id);
      notify.success('Retry queued');
      onChanged();
    } catch (err) {
      notify.error(err, 'Retry failed');
    } finally {
      setRetrying(false);
    }
  }

  return (
    <>
      <tr className="table-row group reveal-scope cursor-pointer" onClick={onOpen}>
        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selected}
            disabled={!selectable}
            onChange={(e) => onSelect(e.target.checked)}
            aria-label={`Select ${job.companyName}`}
            title={selectable ? 'Select for bulk download' : 'Not selectable until completed'}
          />
        </td>
        <td className="px-3 py-2 text-strong truncate reveal-on-focus max-w-[140px]" title={job.profileName}>
          {job.profileName}
        </td>
        <td className="px-3 py-2 text-strong max-w-[200px]" title={job.jobUrl || job.companyName}>
          <div className="truncate reveal-on-focus">
            {safeHref(job.jobUrl) ? (
              <a href={safeHref(job.jobUrl)} target="_blank" rel="noreferrer" className="link">
                {job.companyName}
              </a>
            ) : (
              job.companyName
            )}
          </div>
          {job.matchSnippet && (
            <div className="text-[11px] text-muted italic mt-0.5 line-clamp-2 reveal-on-focus" title={job.matchSnippet}>
              {job.matchSnippet}
            </div>
          )}
        </td>
        <td className="px-3 py-2">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${STATUS_BADGE[job.status]}`}>
            {inFlight && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
            {STATUS_LABEL[job.status]}
          </span>
          {inFlight && (
            <div className="text-[11px] text-muted mt-0.5">{STEP_LABEL[job.step]}…</div>
          )}
          {isFailed && job.errorMessage && (
            <div
              className="text-[11px] text-red-600 dark:text-red-400 mt-0.5 line-clamp-2 reveal-on-focus max-w-[220px]"
              title={job.errorMessage}
            >
              {job.errorMessage}
            </div>
          )}
        </td>
        <td className="px-3 py-2 whitespace-nowrap">
          {job.matchScore ? <TailoredScore m={job.matchScore} /> : <span className="text-faint">—</span>}
        </td>
        <td className="px-3 py-2">
          {job.fixedFrom ? (
            // A Job Applies fixed-resume fork: no model ran, the uploaded resume was copied for the job.
            <span className="badge badge-success" title="Fixed resume: the best uploaded resume, copied for this job by Auto apply">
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
        <td className="px-3 py-2 text-xs text-muted whitespace-nowrap">{elapsed}</td>
        <td className="px-3 py-2 text-xs text-muted whitespace-nowrap tabular-nums" title={
          (job.inputTokens != null || job.outputTokens != null || job.reasoningTokens != null)
            ? `input ${job.inputTokens ?? 0} · output ${job.outputTokens ?? 0} · reasoning ${job.reasoningTokens ?? 0}` +
              (job.estimatedCostUsd != null ? ` · est. cost ${formatUsd(job.estimatedCostUsd)}` : '')
            : 'No usage recorded'
        }>
          {job.inputTokens != null || job.outputTokens != null
            ? `${(job.inputTokens ?? 0).toLocaleString()} / ${(job.outputTokens ?? 0).toLocaleString()}`
            : '—'}
          {job.estimatedCostUsd != null && (
            <div className="text-[11px] text-faint">{formatUsd(job.estimatedCostUsd)}</div>
          )}
        </td>
        <td className="px-3 py-2 text-xs max-w-[150px]">
          {job.pdfFilename ? (
            <span className="block truncate text-body font-mono" title={job.pdfFilename.split('/').pop()}>
              {job.pdfFilename.split('/').pop()}
            </span>
          ) : (
            <span className="text-faint">—</span>
          )}
        </td>
        <td className="px-3 py-2 text-xs text-muted whitespace-nowrap" title={created ? created.toLocaleString() : undefined}>
          {shortDate(created)}
        </td>
        <td className="px-3 py-2 text-xs text-muted whitespace-nowrap" title={generated ? generated.toLocaleString() : undefined}>
          {shortDate(generated)}
        </td>
        <td
          className="sticky right-0 z-10 bg-white dark:bg-zinc-950 group-hover:bg-zinc-50 dark:group-hover:bg-zinc-900 border-l border-zinc-200/80 dark:border-zinc-700/30 px-3 py-2 text-right"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex gap-1 justify-end">
            {isFailed && (
              <button
                type="button"
                onClick={retry}
                disabled={retrying}
                className="p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted disabled:opacity-50"
                title={retryTitle}
                aria-label={retryTitle}
              >
                {retrying ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />}
              </button>
            )}
            <button
              type="button"
              onClick={download}
              disabled={downloading || job.status !== 'completed'}
              className={`p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted disabled:opacity-30 disabled:cursor-not-allowed ${
                job.status === 'completed' ? '' : 'invisible'
              }`}
              title={job.hasPdf ? 'Download PDF' : 'PDF missing — try anyway'}
              aria-label={`Download PDF for ${job.companyName}${job.hasPdf ? '' : ' (PDF missing, try anyway)'}`}
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}
            </button>
            <button
              type="button"
              onClick={onOpen}
              className="p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted relative"
              title="Open screening Q&A panel"
              aria-label={`Open screening Q&A for ${job.companyName}${
                hasAnswers ? ` (${job.screeningPairs!.length} answer${job.screeningPairs!.length === 1 ? '' : 's'})` : ''
              }`}
            >
              <MessageSquare className="w-4 h-4" aria-hidden />
              {hasAnswers && (
                <span aria-hidden className="absolute -top-1 -right-1 inline-flex items-center justify-center text-[9px] font-semibold text-white bg-primary rounded-full w-3.5 h-3.5">
                  {job.screeningPairs!.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={deleting || inFlight}
              className="p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-muted disabled:opacity-50"
              title={inFlight ? 'Cannot delete while running' : 'Delete'}
              aria-label={`Delete build for ${job.companyName}${inFlight ? ' (cannot delete while running)' : ''}`}
            >
              <Trash2 className="w-4 h-4" aria-hidden />
            </button>
            <ConfirmDialog
              open={!!linkedWarning}
              title="Resume linked to an interview"
              body={linkedWarning}
              confirmLabel="Delete anyway"
              busy={deleting}
              onConfirm={() => void remove(true)}
              onCancel={() => setLinkedWarning(null)}
            />
          </div>
        </td>
      </tr>
    </>
  );
}


function ScreeningPanel({
  job, onClose, onChanged,
}: {
  job: ResumeJob;
  onClose: () => void;
  onChanged: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const [entered, setEntered] = useState(false);
  const [jdOpen, setJdOpen] = useState(false);
  const [jdCopied, setJdCopied] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useDialog(true, panelRef, onClose);

  async function copyJobDescription() {
    const content = job.jobDescription || '';
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setJdCopied(true);
      notify.success('Job description copied');
      window.setTimeout(() => setJdCopied(false), 1200);
    } catch {
      notify.error('Failed to copy');
    }
  }

  return (
    <>
      <button
        type="button"
        className={`drawer-overlay ${entered ? 'is-open' : ''}`}
        onClick={onClose}
        aria-label="Close screening panel"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`drawer right-0 w-full sm:w-[480px] outline-none ${entered ? 'is-open' : ''}`}
      >
        <header className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs text-muted">Screening Q&amp;A</div>
            <div className="flex items-center gap-2 min-w-0">
              <h2 id={titleId} className="font-semibold text-strong truncate">{job.companyName}</h2>
              {job.source === 'job_applies' &&
                (job.jobsDay ? (
                  <Link to={`/jobs/days/${job.jobsDay}`} className="badge-neutral shrink-0 gap-1 text-[10px] hover:underline"
                    title="Open the Jobs page day this resume was tailored on">
                    From Jobs: {job.jobsDay}<span aria-hidden>↗</span>
                  </Link>
                ) : job.jobApplyRunId ? (
                  <Link
                    to={`/job-applies/${job.jobApplyRunId}`}
                    className="badge-neutral shrink-0 max-w-[220px] gap-1 text-[10px] hover:underline"
                    title={`Open the Auto apply run this resume was tailored in: ${job.jobApplyRunName}`}
                  >
                    <span className="truncate">From run: {job.jobApplyRunName}</span>
                    <span aria-hidden>↗</span>
                  </Link>
                ) : (
                  <span className="badge-neutral shrink-0 text-[10px]" title="Tailored from an Auto apply run">
                    From an Auto apply run
                  </span>
                ))}
            </div>
            <div className="truncate text-sm font-medium text-body">{job.profileName}</div>
            {job.screeningLlmProvider && (
              <div className="mt-1">
                <span className="text-[11px] text-muted mr-1">Last Q&amp;A:</span>
                <LlmProviderBadge
                  provider={job.screeningLlmProvider}
                  model={job.screeningLlmModel}
                  fallbackUsed={job.screeningLlmFallbackUsed}
                />
              </div>
            )}
          </div>
          <button type="button" onClick={onClose} className="btn-icon" aria-label="Close"><X className="w-4 h-4" aria-hidden /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {(job.resumeLlmFallbackReason || job.screeningLlmFallbackReason) && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-1.5">
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">Fallback details</div>
              {job.resumeLlmFallbackReason && (
                <div className="text-[12px] text-amber-800 dark:text-amber-300 leading-snug">
                  <span className="font-medium">Resume:</span> {job.resumeLlmFallbackReason}
                </div>
              )}
              {job.screeningLlmFallbackReason && (
                <div className="text-[12px] text-amber-800 dark:text-amber-300 leading-snug">
                  <span className="font-medium">Screening:</span> {job.screeningLlmFallbackReason}
                </div>
              )}
            </div>
          )}

          <section className="space-y-2">
            <button
              type="button"
              onClick={() => setJdOpen((v) => !v)}
              className="link-inline text-xs text-muted hover:text-sky-600 dark:hover:text-sky-400"
              aria-expanded={jdOpen}
              aria-controls={`${titleId}-jd`}
            >
              <span aria-hidden>{jdOpen ? '▾' : '▸'}</span> Job description
            </button>
            {job.jobDescription && (
              <button
                type="button"
                onClick={copyJobDescription}
                className={
                  'panel w-full text-left px-3 py-2.5 cursor-pointer transition-colors ' +
                  'hover:bg-zinc-50 dark:hover:bg-zinc-800/60 ' +
                  'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400 ' +
                  (jdCopied ? 'ring-1 ring-green-400/60 dark:ring-green-600/50' : '')
                }
                title="Click to copy job description"
              >
                <p className="text-sm text-body">
                  {jdCopied ? 'Copied!' : 'Click to copy job description'}
                </p>
              </button>
            )}
            {jdOpen && (
              <pre id={`${titleId}-jd`} className="text-xs text-body bg-zinc-50 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 whitespace-pre-wrap max-h-72 overflow-y-auto">
                {job.jobDescription || '(no JD stored)'}
              </pre>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-muted">Cover letter</h3>
            <CoverLetterSection job={job} onChanged={onChanged} showProvider />
          </section>

          <AnswersSection job={job} />
        </div>

        <footer className="px-6 py-5 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
          <AskForm job={job} onChanged={onChanged} />
        </footer>
      </aside>
    </>
  );
}

function SaveFolderStatus() {
  const [fsa, setFsa] = useState(false);
  const [dirName, setDirName] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const m = await import('../lib/downloadDir');
      setFsa(m.isFsaSupported());
      setDirName(m.cachedDirName());
    })();
  }, []);
  if (!fsa) return null;
  return (
    <span className="text-[11px] text-muted flex items-center gap-1">
      {dirName ? (
        <>
          Saving to <code className="bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded text-body">{dirName}/</code>
          <button
            type="button"
            onClick={async () => {
              const m = await import('../lib/downloadDir');
              m.resetDownloadDir();
              setDirName(null);
            }}
            className="link text-faint underline"
            aria-label="Change download folder"
          >
            change
          </button>
        </>
      ) : (
        <span className="text-faint">First download will ask for a folder</span>
      )}
    </span>
  );
}

