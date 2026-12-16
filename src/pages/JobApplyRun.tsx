import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { useParams } from 'react-router-dom';
import { CheckCheck, ChevronDown, ChevronRight, Copy, Download, ExternalLink, FileText, Keyboard, Sparkles, Square, X } from 'lucide-react';
import * as api from '../api/endpoints';
import type { JobApplyAppliedFilter, JobApplyMarkRef, JobApplyRow, JobApplySuggestion, JobApplyView } from '../api/endpoints';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import ConfirmDialog from '../components/ConfirmDialog';
import Spinner from '../components/Spinner';
import { useConfirmDialog } from '../components/useConfirmDialog';
import RowDetail from '../components/jobApplies/RowDetail';
import Pagination from '../components/Pagination';
import { type AppliedFile, ProfileCells, firstReadyTailored, orderedProfiles } from '../components/jobApplies/Suggestions';
import { JobRoleMarks } from '../components/jobApplies/JobRoleMarks';
import ApplyWorkflow from '../components/jobApplies/ApplyWorkflow';
import { APPLIED_UI } from '../components/jobApplies/appliedUi';
import RunSummary from '../components/jobApplies/RunSummary';
import RunFilters from '../components/jobApplies/RunFilters';
import RunFlags from '../components/jobApplies/RunFlags';
import ShortcutsDialog from '../components/jobApplies/ShortcutsDialog';
import StepTrack, { type Step } from '../components/jobApplies/StepTrack';
import ScreeningReport from '../components/jobApplies/ScreeningReport';
import SourceLine from '../components/jobApplies/SourceLine';
import TailorDialog, { type TailorResult } from '../components/jobApplies/TailorDialog';
import { saveResumes as saveResumesTo } from '../components/jobApplies/download';
import ExportSheetDialog from '../components/jobApplies/ExportSheetDialog';
import JobInfoPanel from '../components/jobApplies/JobInfoPanel';
import { useRunRefresh } from '../components/jobApplies/useRunRefresh';
import { useDiscardGuard } from '../components/jobScraper/useDiscardGuard';
import Segmented from '../components/Segmented';
import {
  ageDays,
  collectLinks,
  formatDate,
  isActive,
  runStep,
  locationLabel,
} from '../components/jobApplies/format';
import { notify } from '../lib/notify';
import { EmptyState, ErrorState, LoadingState, TableStateRow } from '../components/states';
import { useModelChoice, type ModelChoice } from '../lib/useModelChoice';
import { safeHref } from '../lib/safeHref';

/** The table's columns: select, job (with its flags), location, then one profile's 4 cells (ProfileCells). */
const COLS = 7;
const PAGE_SIZE_KEY = 'jobApplies.pageSize';
/** The run table keeps its own sizes (not the shared 10/20/50/100). */
const PAGE_SIZES = [25, 50, 100, 200];

function readPageSize(): number {
  try {
    const n = Number(window.localStorage.getItem(PAGE_SIZE_KEY));
    return PAGE_SIZES.includes(n) ? n : 50;
  } catch {
    return 50;
  }
}

function localMidnightIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'open';
  }
}

const pickedModel = (c: ModelChoice) => c.options.find((o) => o.id === c.value);

function capitalize(s?: string | null): string {
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}


type RowsPage = Awaited<ReturnType<typeof api.listJobApplyRows>> & { _key?: string };

export default function JobApplyRun() {
  const { runId = '' } = useParams();
  const [view, setView] = useState<JobApplyView>('suggested');
  const [appliedFilter, setAppliedFilter] = useState<JobApplyAppliedFilter>(APPLIED_UI ? 'no' : 'any');
  const [accountId, setAccountId] = useState('');
  const [maxEmployees, setMaxEmployees] = useState<number | undefined>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readPageSize);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Tailored resumes picked for download (resume job ids); kept across buckets and pages.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [downloadingPicked, setDownloadingPicked] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [thresholdDraft, setThresholdDraft] = useState<number | null>(null);
  // `bulk`: Mark applied on the selected jobs; `retry`: Retry failed. (Dialogs show their own busy state.)
  const [busy, setBusy] = useState<'retry' | 'bulk' | null>(null);
  const [ask, confirmDialog] = useConfirmDialog();
  const [showExport, setShowExport] = useState(false);
  // Asked before exporting while some applications have no resume to send yet (they'd be left out of the sheet).
  const [confirmExport, setConfirmExport] = useState(false);
  const [infoRow, setInfoRow] = useState<string | null>(null);
  // The info panel's unsaved edits: closing it, opening another job or leaving the page asks first.
  const discard = useDiscardGuard();
  const openInfo = (id: string) => (id === infoRow ? undefined : discard.guard(() => setInfoRow(id)));
  // An earlier step opened from the step track (null: the run's own step).
  const [stepView, setStepView] = useState<Step | null>(null);
  const [tailorOpen, setTailorOpen] = useState(false);
  // The jobs the open tailor dialog is for: the ones that were selected when it opened, or null for every suggested job.
  const [tailorRowIds, setTailorRowIds] = useState<string[] | null>(null);
  // Picked in the tailor dialog and remembered (Job Applies' own, from its cheap models). '' when the model list can't
  // load: the server then uses its default.
  const resumeModel = useModelChoice('resume', 'job_applies');
  const resumeModelLabel = pickedModel(resumeModel)?.label ?? 'the selected model';
  const resumeModelId = resumeModel.value || undefined;
  const [since] = useState(localMidnightIso);
  const rowRefs = useRef(new Map<string, HTMLTableSectionElement>());

  const tailoringPending = (r?: api.JobApplyRun) => !!r?.tailoring && r.tailoring.queued + r.tailoring.inProgress > 0;
  const { data: run, error: runError, isValidating: runLoading, mutate: mutateRun } = useSWR(
    ['job-apply-run', runId, since],
    () => api.getJobApplyRun(runId, since),
    { refreshInterval: (latest) => (latest && (isActive(latest.status) || tailoringPending(latest)) ? 3000 : 0) },
  );
  const active = run ? isActive(run.status) : false;
  const refreshRun = useRunRefresh(runId);
  // Jobs other people corrected or approved since this run read them: bring them up to date once per status (no fetch,
  // no AI call).
  const syncedFor = useRef('');
  useEffect(() => {
    if (!run || active) return;
    const mark = `${runId}:${run.status}`;
    if (syncedFor.current === mark) return;
    syncedFor.current = mark;
    api
      .syncJobApplyRunInfo(runId)
      .then(async (res) => {
        if (!res.updated) return;
        await refreshRun();
        notify.info(`${res.updated} job${res.updated === 1 ? '' : 's'} updated from corrections and approvals made by others`);
      })
      .catch(() => undefined);
  }, [run, active, runId, refreshRun]);
  const polling = active || tailoringPending(run);

  // The response carries the key it answers, so a failed filter or page change is not shown as the previous key's rows.
  const rowsKey = run ? JSON.stringify(['job-apply-rows', runId, view, appliedFilter, accountId, maxEmployees, page, pageSize, run.threshold]) : null;
  const { data: rowsRaw, error: rowsError, isLoading: rowsLoading, isValidating: rowsValidating, mutate: mutateRows } = useSWR<RowsPage>(
    rowsKey,
    () => api.listJobApplyRows(runId, { view, applied: appliedFilter, accountId, maxEmployees, page, limit: pageSize }).then((r) => ({ ...r, _key: rowsKey ?? '' })),
    { refreshInterval: polling ? 3000 : 0, keepPreviousData: true },
  );
  const rowsStale = !!rowsRaw && rowsRaw._key !== rowsKey;
  // Failed for this key with nothing of this key to show: error state, no rows, no pager.
  const rowsFailed = !!rowsError && (!rowsRaw || rowsStale);
  const rowsData = rowsFailed ? undefined : rowsRaw;
  const rows = useMemo(() => rowsData?.rows ?? [], [rowsData]);
  const pagination = rowsData?.pagination;

  const profileNames = useMemo(
    () => Object.fromEntries((run?.profiles ?? []).map((p) => [p.accountId, p.name])),
    [run?.profiles],
  );
  const profilesById = useMemo(() => new Map((run?.profiles ?? []).map((p) => [p.accountId, p])), [run?.profiles]);
  const resumesById = useMemo(() => new Map((run?.resumes ?? []).map((r) => [r.resumeId, r])), [run?.resumes]);
  const healthByResume = useMemo(
    () => Object.fromEntries((run?.resumes ?? []).map((r) => [r.resumeId, r.health])),
    [run?.resumes],
  );

  // Debounced threshold change: PATCH the run, then the rows key (which includes the threshold) refetches.
  const threshold = thresholdDraft ?? run?.threshold ?? 75;
  const [savingThreshold, setSavingThreshold] = useState(false);
  // From the slider moving until the run's counts for the new minimum are in: the workflow shows a spinner meanwhile.
  const recounting = thresholdDraft !== null || savingThreshold;
  const debounce = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (thresholdDraft === null || !run || thresholdDraft === run.threshold) return;
    window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(async () => {
      setSavingThreshold(true);
      try {
        const updated = await api.updateJobApplyRun(runId, { threshold: thresholdDraft });
        // The reply has no application counts: keep the current ones on screen, then fetch the run again for the
        // new minimum's (the Export / Tailor steps and the counts under the slider).
        await mutateRun(
          { ...run, ...updated, appliedInRun: run.appliedInRun, appliedSince: run.appliedSince, applications: run.applications },
          { revalidate: false },
        );
        setThresholdDraft(null);
        setPage(1);
        await mutateRun();
      } catch (err) {
        notify.error(err, "Couldn't update the minimum score");
      } finally {
        setSavingThreshold(false);
      }
    }, 400);
    return () => window.clearTimeout(debounce.current);
  }, [thresholdDraft, run, runId, mutateRun]);

  // Keep the keyboard focus on a row that exists; scroll it into view.
  useEffect(() => {
    if (rows.length && (!focusedId || !rows.some((r) => r._id === focusedId))) setFocusedId(rows[0]._id);
  }, [rows, focusedId]);
  useEffect(() => {
    if (focusedId) rowRefs.current.get(focusedId)?.scrollIntoView({ block: 'nearest' });
  }, [focusedId]);

  const resetPaging = () => {
    setPage(1);
    setExpanded(null);
    setSelected(new Set());
  };
  const changePageSize = (n: number) => {
    setPageSize(n);
    resetPaging();
    try {
      window.localStorage.setItem(PAGE_SIZE_KEY, String(n));
    } catch {
      /* storage unavailable */
    }
  };
  const goToPage = (p: number) => {
    setPage(p);
    setExpanded(null);
    setSelected(new Set());
    setFocusedId(null);
  };

  const sameFile = (m: { resumeId?: string | null; tailoredJobId?: string | null }, f: AppliedFile) =>
    f.tailoredJobId ? m.tailoredJobId === f.tailoredJobId : !!f.resumeId && m.resumeId === f.resumeId;

  /** Optimistic: the row shows the change at once; on failure the server state is reloaded. */
  const toggleFile = useCallback(
    async (row: JobApplyRow, file: AppliedFile, applied: boolean, label: string, { undo = true } = {}) => {
      if (row.appliedResumes.some((m) => sameFile(m, file)) === applied) return;
      await mutateRows(
        (prev: RowsPage | undefined) =>
          prev && {
            ...prev,
            rows: prev.rows.map((r) => {
              if (r._id !== row._id) return r;
              const marks = applied
                ? [...r.appliedResumes, { ...file, at: new Date().toISOString() }]
                : r.appliedResumes.filter((m) => !sameFile(m, file));
              const stillMarked = marks.some((m) => m.accountId === file.accountId);
              const applications = r.applications.map((a) =>
                a.accountId !== file.accountId ? a : { ...a, state: stillMarked ? ('applied' as const) : ('ready' as const) },
              );
              const done = applications.length ? applications.every((a) => a.state === 'applied') : marks.length > 0;
              return { ...r, applied: done, appliedResumes: marks, applications };
            }),
          },
        { revalidate: false },
      );
      const delta = applied ? 1 : -1;
      void mutateRun(
        (prev) => prev && { ...prev, appliedInRun: (prev.appliedInRun ?? 0) + delta, appliedSince: (prev.appliedSince ?? 0) + delta },
        { revalidate: false },
      );
      try {
        await api.setJobApplyResumeApplied(row._id, { ...file, applied });
        void mutateRun();
        if (applied && undo) {
          notify.action(
            `Applied: ${row.title || 'job'} · ${label}`,
            'Undo',
            () => void toggleFile({ ...row, appliedResumes: [...row.appliedResumes, { ...file, at: null }] }, file, false, label, { undo: false }),
            { duration: 4000 },
          );
        }
      } catch (err) {
        notify.error(err, "Couldn't save. The list was reloaded.");
        void mutateRows();
        void mutateRun();
      }
    },
    [mutateRows, mutateRun],
  );
  const toggleApplied = useCallback(
    (row: JobApplyRow, s: JobApplySuggestion, applied: boolean) =>
      toggleFile(row, { accountId: s.accountId, resumeId: s.resumeId }, applied, `${profileNames[s.accountId] ?? 'Profile'} · ${s.filename}`),
    [toggleFile, profileNames],
  );

  // Tailor requests in flight (row + profile): their buttons show "Tailoring…", and a second click or `t` press waits
  // for the first. The ref answers at once; the state drives the buttons.
  const tailoringNow = useRef(new Set<string>());
  const [tailoringKeys, setTailoringKeys] = useState<ReadonlySet<string>>(new Set());
  /** Queue one profile's tailored resume for this job; throws on failure (the caller reports it). */
  const startTailor = useCallback(
    async (row: JobApplyRow, accountId: string) => {
      const key = `${row._id}:${accountId}`;
      if (tailoringNow.current.has(key)) return;
      tailoringNow.current.add(key);
      setTailoringKeys(new Set(tailoringNow.current));
      try {
        const { tailored } = await api.tailorJobApplyRow(row._id, { accountId, resumeModel: resumeModelId });
        await mutateRows(
          (prev: RowsPage | undefined) =>
            prev && {
              ...prev,
              rows: prev.rows.map((r) =>
                r._id === row._id ? { ...r, tailored: [...r.tailored.filter((t) => t.accountId !== accountId), tailored] } : r,
              ),
            },
          { revalidate: false },
        );
        void mutateRun();
      } finally {
        tailoringNow.current.delete(key);
        setTailoringKeys(new Set(tailoringNow.current));
      }
    },
    [mutateRows, mutateRun, resumeModelId],
  );
  const tailor = useCallback(
    (row: JobApplyRow, accountId: string) => startTailor(row, accountId).catch((err: unknown) => void notify.error(err, "Couldn't start tailoring")),
    [startTailor],
  );
  /** Tailor again over a finished resume (a paid AI call that replaces it): ask first; the dialog shows a failure. */
  const retailor = (row: JobApplyRow, accountId: string, fixed: boolean) => {
    const who = profileNames[accountId] ?? 'this profile';
    void ask({
      title: fixed ? 'Tailor a resume instead?' : 'Tailor this resume again?',
      body: fixed
        ? `${who}'s fixed resume for ${row.title || 'this job'} is replaced by a new tailored one. This uses an AI call.`
        : `${who}'s tailored resume for ${row.title || 'this job'} is replaced by a new one. This uses another AI call.`,
      confirmLabel: fixed ? 'Tailor resume' : 'Tailor again',
      busyLabel: 'Tailoring…',
      tone: 'default',
      action: async () => {
        await startTailor(row, accountId);
        notify.success(`Tailoring a new resume for ${who}`);
      },
    });
  };

  /** Save the resume prompt a profile tailors this job with; the row comes back with the new choice. */
  const changePrompt = useCallback(
    async (row: JobApplyRow, accountId: string, promptId: string) => {
      try {
        const updated = await api.setJobApplyRowPrompt(row._id, { accountId, promptId });
        await mutateRows(
          (prev: RowsPage | undefined) =>
            prev && { ...prev, rows: prev.rows.map((r) => (r._id === row._id ? { ...r, prompt: updated.prompt } : r)) },
          { revalidate: false },
        );
      } catch (err) {
        notify.error(err, "Couldn't change the prompt");
      }
    },
    [mutateRows],
  );

  /** Tailor for every profile this job is open to that has no tailored resume yet (or only a failed one). */
  const tailorRow = useCallback(
    async (row: JobApplyRow) => {
      for (const acc of orderedProfiles(row)) {
        const t = row.tailored.find((x) => x.accountId === acc);
        if (!t || t.status === 'failed') await tailor(row, acc);
      }
    },
    [tailor],
  );

  const saveResumes = useCallback(
    async (body: api.JobApplyDownloadRequest) => {
      setDownloadingPicked(true);
      try {
        await saveResumesTo(runId, body);
      } finally {
        setDownloadingPicked(false);
      }
    },
    [runId],
  );

  const downloadTailored = useCallback(
    (t: api.JobApplyTailored) => {
      if (t.status === 'completed') void saveResumes({ files: [{ kind: 'tailored', tailoredJobId: t.jobId }] });
    },
    [saveResumes],
  );

  const pick = useCallback((jobId: string, on: boolean) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(jobId);
      else next.delete(jobId);
      return next;
    });
  }, []);

  /** One template resume of this job, saved like the Resume page (<Profile>/<Company>/Resume.pdf). */
  const download = useCallback(
    (row: JobApplyRow, s: { accountId: string; resumeId: string }) => {
      if (!resumesById.get(s.resumeId)?.hasFile) {
        notify.info('The original file isn’t stored for this resume');
        return;
      }
      void saveResumes({ files: [{ kind: 'uploaded', rowId: row._id, accountId: s.accountId, resumeId: s.resumeId }] });
    },
    [resumesById, saveResumes],
  );

  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const undoToast = (text: string, marks: JobApplyMarkRef[]) =>
    notify.action(
      text,
      'Undo',
      async () => {
        try {
          await api.unmarkJobApplied(runId, marks);
          await Promise.all([mutateRows(), mutateRun()]);
        } catch (err) {
          notify.error(err, "Couldn't undo");
        }
      },
      { duration: 8000 },
    );

  const applicationsText = (n: number) => `${n} application${n === 1 ? '' : 's'}`;

  /** Mark every ready application applied, on all suggested jobs or on the selected ones; throws on failure. */
  const markApplied = async (scope: 'selected' | 'all') => {
    const res = await api.markTopJobApplied(runId, scope === 'all' ? { all: true, accountId } : { rowIds: [...selected], accountId });
    setSelected(new Set());
    await Promise.all([mutateRows(), mutateRun()]);
    if (!res.marked) {
      notify.info('Nothing to mark: no ready application on those jobs (already applied, still tailoring, or no resume).');
      return;
    }
    undoToast(`Marked ${applicationsText(res.marked)} applied`, res.marks);
  };
  const markSelected = async () => {
    if (busy) return;
    setBusy('bulk');
    try {
      await markApplied('selected');
    } catch (err) {
      notify.error(err, "Couldn't mark the jobs applied");
    } finally {
      setBusy(null);
    }
  };
  /** Mark applied across all pages: the confirm stays open and busy until it's done, and shows a failure. */
  const askMarkAll = () => {
    const c = run?.applications;
    const ready = accountId ? c?.byProfile.find((p) => p.accountId === accountId)?.ready ?? 0 : c?.ready ?? 0;
    const left = accountId ? 0 : (c?.tailoring ?? 0) + (c?.needsResume ?? 0);
    void ask({
      title: 'Mark as applied?',
      tone: 'default',
      body: (
        <div className="space-y-2">
          <p>
            <span className="font-semibold">{applicationsText(ready)}</span>
            {accountId ? ` of ${profileNames[accountId] ?? 'this profile'}` : ''} will be marked applied, across all pages: each
            profile with its tailored resume when it’s ready, otherwise its matching uploaded resume.
          </p>
          {left > 0 && <p className="hint">{applicationsText(left)} still tailoring or without a resume are left as they are.</p>}
          <p className="hint">You can undo it right after.</p>
        </div>
      ),
      confirmLabel: 'Mark applied',
      busyLabel: 'Marking…',
      action: () => markApplied('all'),
    });
  };

  /** `a`: mark this job's ready applications applied, at once on screen, then save. */
  const markRow = useCallback(
    async (row: JobApplyRow) => {
      const ready = row.applications.filter((a) => a.state === 'ready' && (!accountId || a.accountId === accountId));
      if (!ready.length) return;
      const readyIds = new Set(ready.map((a) => a.accountId));
      const patchRow = (fn: (r: JobApplyRow) => JobApplyRow) =>
        mutateRows((prev: RowsPage | undefined) => prev && { ...prev, rows: prev.rows.map((r) => (r._id === row._id ? fn(r) : r)) }, {
          revalidate: false,
        });
      await patchRow((r) => {
        const applications = r.applications.map((a) => (readyIds.has(a.accountId) ? { ...a, state: 'applied' as const } : a));
        return { ...r, applications, applied: applications.every((a) => a.state === 'applied') };
      });
      try {
        const res = await api.markTopJobApplied(runId, { rowIds: [row._id], accountId });
        const at = new Date().toISOString();
        await patchRow((r) => ({ ...r, appliedResumes: [...r.appliedResumes, ...res.marks.map((m) => ({ ...m, at }))] }));
        void mutateRun();
        if (res.marked) {
          const who = res.marks.map((m) => profileNames[m.accountId] ?? 'Profile').join(', ');
          undoToast(`Applied: ${row.title || 'job'} · ${who}`, res.marks);
        }
      } catch (err) {
        notify.error(err, "Couldn't save. The list was reloaded.");
        void mutateRows();
        void mutateRun();
      }
    },
    [accountId, mutateRows, mutateRun, profileNames, runId],
  );

  // Keyboard flow for fast applying (see SHORTCUTS).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (stepView !== null) return; // an earlier step is shown: the shortcuts act on step 3's table
      if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target)) return;
      if (e.key === '?') {
        e.preventDefault();
        setShowHelp((v) => !v);
        return;
      }
      if (document.documentElement.classList.contains('dialog-open') || !rows.length) return;
      const idx = Math.max(0, rows.findIndex((r) => r._id === focusedId));
      const row = rows[idx];
      const move = (delta: number) => {
        const next = idx + delta;
        if (next >= 0 && next < rows.length) setFocusedId(rows[next]._id);
        else if (next >= rows.length && pagination?.hasNext) goToPage(page + 1);
        else if (next < 0 && pagination?.hasPrev) goToPage(page - 1);
      };
      const key = e.key.toLowerCase();
      if (key === 'j') move(1);
      else if (key === 'k') move(-1);
      else if (key === 'o' && safeHref(row.url)) window.open(safeHref(row.url), '_blank', 'noopener');
      else if (key === 't') void tailorRow(row);
      else if (key === 'd') {
        const ready = firstReadyTailored(row);
        if (ready) downloadTailored(ready);
        else if (row.suggestions[0]) download(row, row.suggestions[0]);
      }
      else if (key === 'x') toggleSelected(row._id);
      else if (key === 'c') void copyLinks(selectedRows.length ? selectedRows : [row]);
      else if (e.key === 'Enter') setExpanded((cur) => (cur === row._id ? null : row._id));
      else if (APPLIED_UI && key === 'a') {
        // Every profile with a resume ready; ones already applied are left (no second application / bid).
        void markRow(row);
        move(1);
      } else if (APPLIED_UI && /^[1-9]$/.test(e.key)) {
        const s = row.suggestions[Number(e.key) - 1];
        if (!s) return;
        void toggleApplied(row, s, !row.appliedResumes.some((m) => m.resumeId === s.resumeId));
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Open the tailor dialog for the given jobs (the selected ones), or for every suggested job with `null`. */
  const openTailor = (rowIds: string[] | null) => {
    setTailorRowIds(rowIds);
    setTailorOpen(true);
  };

  const selectedRows = rows.filter((r) => selected.has(r._id));
  // What Download saves for the checked jobs, one per job × profile (only the filtered profile's, when filtering): its
  // tailored resume when ready, else its highest template resume at or above the minimum score; plus tailored ones
  // clicked. Profiles below the minimum with nothing tailored are skipped.
  const downloadCount = (() => {
    const tailoredIds = new Set(picked);
    let uploaded = 0;
    for (const r of selectedRows) {
      for (const acc of r.openProfiles) {
        if (accountId && acc !== accountId) continue;
        const t = r.tailored.find((x) => x.accountId === acc && x.status === 'completed');
        const scores = r.resumeScores ?? r.suggestions;
        if (t) tailoredIds.add(t.jobId);
        else if (scores.some((s) => s.accountId === acc && s.total >= (run?.threshold ?? 75))) uploaded += 1;
      }
    }
    return tailoredIds.size + uploaded;
  })();

  /** Copy these jobs' posting links, one per line (each link once). */
  const copyLinks = useCallback(async (jobs: JobApplyRow[]) => {
    const { links, skipped } = collectLinks(jobs);
    if (!links.length) {
      notify.info('None of those jobs has a link to copy');
      return;
    }
    try {
      await navigator.clipboard.writeText(links.join('\n'));
      notify.success(`Copied ${links.length} link${links.length === 1 ? '' : 's'}${skipped ? ` · ${skipped} left out (no link, or repeated)` : ''}`);
    } catch (err) {
      notify.error(err, "Couldn't copy the links");
    }
  }, []);

  const onTailorStarted = (res: TailorResult) => {
    if (tailorRowIds) setSelected(new Set());
    const n = (k: number) => `${k} resume${k === 1 ? '' : 's'}`;
    notify.success(
      res.queued
        ? `Tailoring ${n(res.queued)}${res.skippedCap ? ` · ${res.skippedCap} skipped (daily limit)` : ''}${res.skipped ? ` · ${res.skipped} skipped (no HTML template on the profile)` : ''}`
        : res.skippedCap
          ? `Daily limit reached · ${res.skippedCap} not queued`
          : 'Every job to apply to already has a tailored resume',
    );
    void Promise.all([mutateRows(), mutateRun()]);
  };

  /** Stop the check or scoring run: asked first; the dialog stays busy ("Cancelling…") until it has stopped. */
  const askCancelRun = () =>
    void ask({
      title: 'Cancel this run?',
      body: 'The jobs not checked or scored yet are left as they are. You can start a new run later.',
      confirmLabel: 'Cancel run',
      busyLabel: 'Cancelling…',
      action: async () => {
        await api.cancelJobApplyRun(runId);
        await mutateRun();
      },
    });

  /** Cancel the run's queued tailored resumes: asked first, with the count; the dialog shows a failure. */
  const askCancelTailoring = () => {
    const queued = run?.tailoring?.queued ?? 0;
    void ask({
      title: `Cancel ${queued} queued resume${queued === 1 ? '' : 's'}?`,
      body: 'They won’t be generated and won’t count toward today’s limit. Resumes already generating will finish. You can tailor those jobs again later.',
      confirmLabel: 'Cancel queued',
      busyLabel: 'Cancelling…',
      action: async () => {
        const { cancelled } = await api.cancelJobApplyTailoring(runId);
        notify.success(cancelled ? `Cancelled ${cancelled} queued resume${cancelled === 1 ? '' : 's'}` : 'Nothing was waiting in the queue');
        await Promise.all([mutateRows(), mutateRun()]);
      },
    });
  };

  const onRetry = async () => {
    if (busy) return;
    setBusy('retry');
    try {
      const res = await api.retryJobApplyRun(runId);
      notify.info(`Retrying ${res.reset} job${res.reset === 1 ? '' : 's'}`);
      await mutateRun();
      await mutateRows();
    } catch (err) {
      notify.error(err, "Couldn't retry");
    } finally {
      setBusy(null);
    }
  };

  if (!run) {
    return (
      <div>
        <PageHeader title="Auto apply" backTo="/job-applies" />
        {runError ? (
          <ErrorState title="Couldn't load this run" error={runError} onRetry={() => void mutateRun()} retrying={runLoading} />
        ) : (
          <LoadingState label="Loading run…" />
        )}
      </div>
    );
  }
  const cancelRunButton = active && (
    <Button variant="outline" size="sm" icon={<Square className="h-4 w-4" aria-hidden />} onClick={askCancelRun}>
      Cancel run
    </Button>
  );

  // Screen phase: progress while jobs are checked, then the report where profiles are picked per location group.
  if (run.phase === 'screen') {
    const c = run.counts;
    const done = Math.min(c.total, c.extracted + c.failed);
    return (
      <div className="space-y-5">
        <PageHeader title={run.fileName} backTo="/job-applies" action={cancelRunButton || undefined} />
        {confirmDialog}
        <StepTrack
          current={stepView ?? runStep(run)}
          reached={runStep(run)}
          onStep={(s) => setStepView(s === runStep(run) ? null : s)}
          hint={
            stepView === 1
              ? 'Every job and what the check found. Go to ② to pick who applies.'
              : run.status === 'screened'
                ? 'Pick who applies in each market, then score. Next: the best resume per job, ready to tailor and apply.'
                : 'Opening every link and reading each job. Next: you pick which profiles apply in each market.'
          }
        />
        {(run.status !== 'screened' || stepView === 1) && <SourceLine run={run} />}
        {run.status === 'screened' && stepView === 1 ? (
          <ScreeningReport runId={runId} checksOnly onRunChanged={() => void mutateRun()} />
        ) : run.status === 'screened' ? (
          <ScreeningReport runId={runId} onStarted={() => void mutateRun()} onRunChanged={() => void mutateRun()} />
        ) : active ? (
          <section className="panel space-y-3 p-6" aria-label="Checking jobs">
            <p className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300" role="status">
              <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />
              Checking {done} / {c.total} jobs · {c.extracted} read · {c.failed} couldn’t be used so far
            </p>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
              role="progressbar"
              aria-valuenow={c.total ? Math.round((done / c.total) * 100) : 0}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Checking jobs"
            >
              <div className="h-full rounded-full bg-sky-600 dark:bg-sky-400" style={{ width: `${c.total ? (done / c.total) * 100 : 0}%` }} />
            </div>
            <p className="hint">You can leave this page: the check keeps running, and the run shows “Ready to review” when it’s done.</p>
          </section>
        ) : (
          <RunSummary run={run} onView={() => undefined} onRetry={onRetry} retrying={busy === 'retry'} />
        )}
      </div>
    );
  }

  const defaultApplied: JobApplyAppliedFilter = APPLIED_UI ? 'no' : 'any';
  const filtersOn = (accountId ? 1 : 0) + (maxEmployees ? 1 : 0) + (appliedFilter !== defaultApplied ? 1 : 0);
  const clearFilters = () => {
    setView('suggested');
    setAppliedFilter(defaultApplied);
    setAccountId('');
    setMaxEmployees(undefined);
    resetPaging();
  };
  const allOnPageSelected = rows.length > 0 && rows.every((r) => selected.has(r._id));
  const header = (
    <>
      <PageHeader
        title={run.fileName}
        backTo="/job-applies"
        action={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setShowHelp(true)}>
              <Keyboard className="h-4 w-4" aria-hidden />
              Shortcuts
            </button>
            {cancelRunButton}
          </>
        }
      />
      {confirmDialog}
      {discard.dialog}
    </>
  );
  const track = (
    <StepTrack
      current={stepView ?? 3}
      reached={run.screenedAt ? 3 : undefined}
      onStep={(s) => setStepView(s === 3 ? null : s)}
      hint={
        stepView === 1
          ? 'Every job and what the check found.'
          : stepView === 2
            ? active
              ? 'Scoring is running with these picks. You can change them once it’s done.'
              : 'Change who applies in each location group, then score again. Your tailored resumes and sheet rows stay.'
            : active
              ? 'Scoring your resumes against each job. Next: tailor the jobs that need it, export to your sheet, apply.'
              : 'Tailor the jobs that need it, export to your sheet, then download the resumes you want.'
      }
    />
  );

  // An earlier step, opened from the step track: ① what the check found, ② the picks (change them, score again).
  if (stepView !== null) {
    return (
      <div className="space-y-5">
        {header}
        {track}
        <button type="button" className="btn-outline btn-sm" onClick={() => setStepView(null)}>
          <ChevronRight className="h-4 w-4 rotate-180" aria-hidden /> Back to ③ Tailor &amp; apply
        </button>

        {stepView === 1 ? (
          <>
            <SourceLine run={run} />
            <ScreeningReport runId={runId} checksOnly readOnly approvable={!active} />
          </>
        ) : active ? (
          <ScreeningReport runId={runId} readOnly assignments={run.assignments} />
        ) : (
          <ScreeningReport
            runId={runId}
            rescore={{ assignments: run.assignments, selection: run.selection, threshold: run.threshold }}
            approvable
            onStarted={() => {
              setStepView(null);
              void mutateRun();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      {track}

      {run.applications && (
        <ApplyWorkflow
          counts={run.applications}
          profileFilter={accountId ? { accountId, name: profileNames[accountId] ?? 'this profile' } : undefined}
          busy={busy !== null}
          updating={recounting}
          tailorModel={resumeModelLabel}
          onTailor={() => openTailor(null)}
          onExport={() =>
            run.applications && run.applications.needsResume + run.applications.tailoring > 0
              ? setConfirmExport(true)
              : setShowExport(true)
          }
          onMark={APPLIED_UI ? askMarkAll : undefined}
        />
      )}

      <RunSummary
        run={run}
        onView={(v) => {
          setView(v);
          setAppliedFilter('any');
          resetPaging();
        }}
        onRetry={onRetry}
        retrying={busy === 'retry'}
        onCancelTailoring={askCancelTailoring}
      />

      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <Segmented
          label="Jobs"
          value={view}
          onChange={(v) => {
            setView(v);
            resetPaging();
          }}
          options={[
            { value: 'suggested', label: 'Suggested', count: run.suggested },
            { value: 'all', label: 'All', count: run.counts.total },
            { value: 'excluded', label: 'Excluded', count: run.excludedCount ?? run.counts.excluded },
            { value: 'failed', label: 'Failed', count: run.counts.failed },
          ]}
        />
        <RunFilters
          appliedFilter={appliedFilter}
          onAppliedFilter={(v) => {
            setAppliedFilter(v);
            resetPaging();
          }}
          accountId={accountId}
          onAccountId={(v) => {
            setAccountId(v);
            resetPaging();
          }}
          profiles={run.profiles ?? []}
          maxEmployees={maxEmployees}
          onMaxEmployees={(v) => {
            setMaxEmployees(v);
            resetPaging();
          }}
          threshold={threshold}
          onThreshold={setThresholdDraft}
          recounting={recounting}
          counts={run.applications}
          active={filtersOn}
        />
      </div>

      {/* The job's info opens beside the table, on the right (above it on narrow screens), as in the step-2 lists. */}
      <div className="flex flex-col-reverse gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-5">
          <div className="flex min-h-[2rem] flex-wrap items-center justify-between gap-3">
            {selected.size > 0 || picked.size > 0 ? (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Selected jobs and resumes">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100">
                  {[
                    selected.size > 0 ? `${selected.size} selected` : '',
                    picked.size > 0 ? `${picked.size} resume${picked.size === 1 ? '' : 's'} picked` : '',
                  ].filter(Boolean).join(' · ')}
                </span>
                <button type="button" className="btn-outline btn-sm" onClick={() => void copyLinks(selectedRows)}>
                  <Copy className="h-4 w-4" aria-hidden />
                  Copy links
                </button>
                <button type="button" className="btn-outline btn-sm" onClick={() => openTailor([...selected])} disabled={busy !== null}>
                  <Sparkles className="h-4 w-4" aria-hidden />
                  Tailor
                </button>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Download className="h-4 w-4" aria-hidden />}
                  busy={downloadingPicked}
                  busyLabel="Downloading…"
                  onClick={() =>
                    void saveResumes({ rowIds: [...selected], accountId: accountId || undefined, tailoredJobIds: [...picked] })
                  }
                  disabled={downloadCount === 0}
                  title={
                    downloadCount
                      ? `Download ${downloadCount} resume${downloadCount === 1 ? '' : 's'} as <Profile>/<Company>/Resume.pdf: each`
                        + ' tailored one when ready, else the highest template resume at or above the minimum score'
                        + (accountId ? ` (${profileNames[accountId] ?? 'this profile'} only)` : '')
                      : 'No resume to send on the selected jobs yet: tailor the ones below the minimum score'
                  }
                >
                  Download{downloadCount ? ` (${downloadCount})` : ''}
                </Button>
                {APPLIED_UI && (
                  <Button
                    variant="success"
                    size="sm"
                    icon={<CheckCheck className="h-4 w-4" aria-hidden />}
                    busy={busy === 'bulk'}
                    busyLabel="Marking…"
                    disabled={busy !== null}
                    onClick={() => void markSelected()}
                  >
                    Mark applied
                  </Button>
                )}
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={() => {
                    setSelected(new Set());
                    setPicked(new Set());
                  }}
                >
                  <X className="h-4 w-4" aria-hidden />
                  Clear
                </button>
              </div>
            ) : (
              <p className="text-sm font-medium text-zinc-800 dark:text-zinc-100">
                {pagination ? pagination.total : '…'} job{pagination?.total === 1 ? '' : 's'}
                {appliedFilter === 'no' ? ' to apply to' : appliedFilter === 'yes' ? ' applied' : ''}
              </p>
            )}
            <Pagination info={pagination} onPage={goToPage} label="Pages (top)" loading={rowsLoading || rowsValidating} />
          </div>

          <div className="table-wrap refresh-region" aria-busy={rowsValidating || undefined}>
            <table className="w-full text-sm">
              <thead className="table-head whitespace-nowrap">
                <tr>
                  <th className="w-8 px-3 py-2 font-medium">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      disabled={!rows.length}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r._id)) : new Set())}
                      aria-label="Select all jobs on this page"
                    />
                  </th>
                  <th className="px-3 py-2 font-medium">Job</th>
                  <th className="px-3 py-2 font-medium">Location</th>
                  <th className="px-3 py-2 font-medium">Profile</th>
                  <th className="px-3 py-2 font-medium">Sample resumes (.pdf)</th>
                  <th className="min-w-[16rem] px-3 py-2 font-medium">Prompt</th>
                  <th className="px-3 py-2 font-medium" title="The job's own resume: tailored, or the fixed resume copied for it">Resume</th>
                </tr>
              </thead>
              {rows.length === 0 && (
                <tbody>
                  <TableStateRow
                    colSpan={COLS}
                    loading={!rowsFailed && (rowsLoading || rowsStale)}
                    error={rowsFailed ? rowsError : undefined}
                    errorTitle="Couldn't load the jobs"
                    onRetry={() => void mutateRows()}
                    retrying={rowsValidating}
                    skeletonRows={5}
                    empty={
                      active ? (
                        <EmptyState compact title="No jobs yet" description="Jobs appear here as they are processed." />
                      ) : filtersOn > 0 || view !== 'suggested' ? (
                        <EmptyState
                          compact
                          title="No jobs match these filters"
                          description="Try another view, profile or company size."
                          action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                        />
                      ) : (
                        <EmptyState
                          compact
                          title={appliedFilter === 'no' ? 'Nothing left to apply to here' : 'No suggested jobs'}
                          description="Switch to All, or lower the minimum score in Filters."
                        />
                      )
                    }
                  />
                </tbody>
              )}
                {rows.map((row) => {
                  const isOpen = expanded === row._id;
                  const isFocused = focusedId === row._id;
                  const age = ageDays(row.postedDate);
                  // One table row per profile the job is open to; the job's own cells span them.
                  const profiles = orderedProfiles(row);
                  const span = Math.max(1, profiles.length);
                  const jobCell = 'px-3 py-2 align-middle';
                  return (
                    <tbody
                      key={row._id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(row._id, el);
                        else rowRefs.current.delete(row._id);
                      }}
                      onClick={() => setFocusedId(row._id)}
                      // not `table-row`: on a <tbody> Tailwind's display utility of that name breaks the table
                      className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/60 ${APPLIED_UI && row.applied ? 'opacity-60' : ''} ${
                        isFocused ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''
                      }`}
                      aria-current={isFocused ? 'true' : undefined}
                    >
                      {(profiles.length ? profiles : [null]).map((acc, i) => (
                        <tr key={acc ?? 'none'} className={i > 0 ? 'border-dashed' : ''}>
                          {i === 0 && (
                            <>
                              <td
                                rowSpan={span}
                                className={`${jobCell} ${isFocused ? 'shadow-[inset_3px_0_0_0] shadow-sky-600 dark:shadow-sky-400' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected.has(row._id)}
                                  onChange={() => toggleSelected(row._id)}
                                  aria-label={`Select ${row.title || 'job'}`}
                                />
                              </td>
                              <td rowSpan={span} className={`${jobCell} min-w-[18rem] max-w-md`}>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    className="btn-icon -ml-1.5"
                                    aria-expanded={isOpen}
                                    aria-label={isOpen ? 'Hide score breakdown' : 'Show score breakdown'}
                                    onClick={() => setExpanded(isOpen ? null : row._id)}
                                    disabled={!row.topScore && row.status !== 'scored' && row.status !== 'excluded'}
                                  >
                                    {isOpen ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                                  </button>
                                  <div className="min-w-0">
                                    {/* wrap rather than truncate: a one-line title holds the column at full width */}
                                    <p className="line-clamp-2 font-medium text-zinc-800 dark:text-zinc-100" title={row.title || undefined}>
                                      {row.title || 'Untitled role'}
                                    </p>
                                    <p className="line-clamp-1 text-xs text-zinc-500">
                                      {row.company}
                                      {safeHref(row.url) && (
                                        <a
                                          href={safeHref(row.url)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="ml-1 inline-flex items-center gap-0.5 text-sky-700 hover:underline dark:text-sky-400"
                                        >
                                          {row.company ? 'open' : hostOf(row.url ?? '')}
                                          <ExternalLink className="h-3 w-3" aria-hidden />
                                          <span className="sr-only">(opens in a new tab)</span>
                                        </a>
                                      )}
                                      <button
                                        type="button"
                                        className="btn-icon ml-1 inline-flex align-middle"
                                        onClick={() => openInfo(row._id)}
                                        aria-label="Job info and description"
                                        title="Job info and description"
                                      >
                                        <FileText className="h-3.5 w-3.5" aria-hidden />
                                      </button>
                                      {row.humanEdited && <span className="badge-info ml-1 align-middle">Edited</span>}
                                    </p>
                                    <p className="text-xs text-muted">
                                      <span className="tabular-nums">#{row.rowIndex}</span> · <span>{row.companySize ?? 'size unknown'}</span>
                                    </p>
                                    <JobRoleMarks jobRole={row.jobRole} />
                                    <div className="mt-1">
                                      <RunFlags row={row} profileNames={profileNames} />
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td rowSpan={span} className={`${jobCell} max-w-[10rem]`}>
                                {row.groupKey ? (
                                  locationLabel(row.groupKey)
                                ) : row.allowedLocations.length ? (
                                  row.allowedLocations.map((l) => l.value).join(', ')
                                ) : (
                                  <span className="hint">Not stated</span>
                                )}
                                <p className="hint">{capitalize(row.workMode) || 'Work mode not stated'}</p>
                                {row.status === 'unassigned' && <p className="hint">No profile picked</p>}
                                <p className="hint whitespace-nowrap">
                                  {row.postedDate ? (
                                    <>
                                      Posted {formatDate(row.postedDate)}
                                      {age !== null && ` · ${age === 0 ? 'today' : `${age}d ago`}`}
                                    </>
                                  ) : (
                                    'Posted: unknown'
                                  )}
                                </p>
                              </td>
                            </>
                          )}
                          {acc ? (
                            <ProfileCells
                              row={row}
                              acc={acc}
                              threshold={run.threshold}
                              profile={profilesById.get(acc)}
                              profileName={profileNames[acc] ?? 'Profile'}
                              hasFile={(id) => !!resumesById.get(id)?.hasFile}
                              onDownload={(s) => download(row, s)}
                              tailorModel={resumeModelLabel}
                              tailoring={tailoringKeys.has(`${row._id}:${acc}`)}
                              onTailor={(a) => void tailor(row, a)}
                              onRetailor={(a, fixed) => retailor(row, a, fixed)}
                              onDownloadTailored={downloadTailored}
                              isPicked={(id) => picked.has(id)}
                              onPick={pick}
                              onPromptChange={(promptId) => changePrompt(row, acc, promptId)}
                            />
                          ) : (
                            <td colSpan={4} className={`${jobCell} hint`}>
                              No profile can take this job (see the flags under the job).
                            </td>
                          )}
                        </tr>
                      ))}
                      {isOpen && (
                        <tr>
                          <td colSpan={COLS} className="bg-zinc-50/60 px-4 py-4 dark:bg-zinc-900/40">
                            <RowDetail rowId={row._id} profileNames={profileNames} healthByResume={healthByResume} />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  );
                })}
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Pagination info={pagination} onPage={goToPage} pageSize={pageSize} onPageSize={changePageSize} sizes={PAGE_SIZES} label="Pages (bottom)" loading={rowsLoading || rowsValidating} />
            <button type="button" className="hint hover:text-zinc-800 dark:hover:text-zinc-200" onClick={() => setShowHelp(true)}>
              Press <kbd className="rounded border border-zinc-300 px-1 font-mono dark:border-zinc-600">?</kbd> for keyboard shortcuts
            </button>
          </div>
        </div>
        {infoRow && (
          <JobInfoPanel
            rowId={infoRow}
            runId={runId}
            onClose={() => setInfoRow(null)}
            onDirty={discard.onDirty}
            canEdit
          />
        )}
      </div>

      <ConfirmDialog
        open={confirmExport}
        title="Some applications have no resume yet"
        body={(() => {
          const c = run.applications;
          const should = c?.needsResume ?? 0;
          const tailoring = c?.tailoring ?? 0;
          return (
            <div className="space-y-2">
              <p>
                {should > 0 && (
                  <>
                    <span className="font-semibold">{applicationsText(should)}</span> {should === 1 ? 'needs' : 'need'} a tailored resume (no
                    template resume at or above {run.threshold})
                  </>
                )}
                {should > 0 && tailoring > 0 && ', and '}
                {tailoring > 0 && (
                  <>
                    <span className="font-semibold">{tailoring}</span> {tailoring === 1 ? 'is' : 'are'} still tailoring
                  </>
                )}
                {'. They won’t be in the sheet now: export again once they’re tailored.'}
              </p>
              <p className="hint">
                {c?.ready ?? 0} ready to export now: {c?.readyTemplate ?? 0} with a template resume, {c?.readyTailored ?? 0} tailored.
              </p>
            </div>
          );
        })()}
        confirmLabel="Export the rest"
        tone="default"
        onConfirm={() => {
          setConfirmExport(false);
          setShowExport(true);
        }}
        onCancel={() => setConfirmExport(false)}
      />

      <TailorDialog
        open={tailorOpen}
        runId={runId}
        profiles={run.profiles ?? []}
        rowIds={tailorRowIds}
        maxEmployees={maxEmployees}
        needsResume={run.applications?.needsResume}
        resumeModel={resumeModel}
        onClose={() => setTailorOpen(false)}
        onStarted={onTailorStarted}
      />

      <ExportSheetDialog
        open={showExport}
        runId={runId}
        onClose={() => setShowExport(false)}
        onExported={() => {
          void mutateRows();
          void mutateRun();
        }}
      />

      <ShortcutsDialog open={showHelp} onClose={() => setShowHelp(false)} />
    </div>
  );
}
