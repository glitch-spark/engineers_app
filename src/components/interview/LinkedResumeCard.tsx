import { useState } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import * as api from '../../api/endpoints';
import Spinner from '../Spinner';
import type { InterviewResumeLink } from '../../api/endpoints';
import { NO_MATCH_REASONS } from '../../lib/interviewForm';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { TailoredScore } from '../jobApplies/Suggestions';
import { KIND_LABEL, shortDay } from './CompanyMatchField';
import { isDeletedResume, saveResumeFile } from './useDeletedResume';
import { useAuth } from '../../auth/useAuth';
import { canRestoreResume, isMissingFile, MISSING_FILE_FOR_CALLER, useResumeRestore } from './useResumeRestore';

export function reasonLabel(reason?: string | null): string {
  return NO_MATCH_REASONS.find((r) => r.value === reason)?.label ?? 'No reason given';
}

/** Save the linked resume: a tailored one's PDF, or an uploaded one's original file (from the profile). With
 * `interviewId` the download is made on that interview's behalf (an assigned caller may open its resume only so).
 * `onMissing` gets a resume whose file is missing from storage (true = it handled it). */
export async function downloadLinkedResume(
  link: InterviewResumeLink, accountId: string, onMissing?: (link: InterviewResumeLink) => boolean, interviewId?: string,
): Promise<void> {
  try {
    if ((link.kind === 'tailored' || link.kind === 'fixed') && link.resumeJobId) {
      await api.downloadTailoredResume(link.resumeJobId, link.filename || 'Resume.pdf', interviewId);
    } else if (link.kind === 'uploaded' && link.resumeId) {
      // A download link, not window.open: after the await the click no longer counts, and popup blockers stop it.
      await saveResumeFile(accountId, link.resumeId, interviewId);
    }
  } catch (err) {
    if (onMissing && isMissingFile(err) && onMissing(link)) return;
    if (isDeletedResume(err) && link.resumeJobId) {
      // The record is gone (deleted in Generated resumes), or this person may not open it.
      notify.error("This resume can't be opened: it was deleted, or it isn't yours to open. Link another resume to this interview.");
      return;
    }
    notify.error(err, 'Download failed');
  }
}

/** A table cell's view of an interview's resume score: the badge, else why there's none. */
export function ResumeScoreCell({ link }: { link?: InterviewResumeLink | null }) {
  if (link?.score) {
    return (
      <span title={`${link.reason === 'fixed_resume' ? 'Fixed resume' : KIND_LABEL[link.kind as 'tailored' | 'fixed' | 'uploaded']}${link.filename ? ` · ${link.filename}` : ''}`}>
        <TailoredScore m={link.score} />
      </span>
    );
  }
  if (!link) return <span className="text-faint" title="No resume linked yet">—</span>;
  if (link.kind === 'none') return <span className="text-faint" title={`No company found · ${reasonLabel(link.reason)}`}>—</span>;
  return <span className="text-xs text-faint" title={link.filename || undefined}>Not scored</span>;
}

/**
 * Download button for a linked resume; nothing for a link with no resume. Inside an interview, pass its `interviewId`
 * and `ownerId`: the download is then made for that interview, and a missing file is only offered to be made again to
 * the owner, admins and interview managers (anyone else is told to ask the owner).
 */
export function LinkedResumeDownload({ link, accountId, compact, interviewId, ownerId }: {
  link: InterviewResumeLink; accountId: string; compact?: boolean; interviewId?: string; ownerId?: string;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const restore = useResumeRestore();
  const offerRestore = (l: InterviewResumeLink) => {
    if (!interviewId || canRestoreResume(user, ownerId)) return restore.offer(l);
    notify.error(MISSING_FILE_FOR_CALLER);
    return true;
  };
  const hasFile = ((link.kind === 'tailored' || link.kind === 'fixed') && link.resumeJobId) || (link.kind === 'uploaded' && link.resumeId);
  if (!hasFile || !accountId) return null;
  const label = `Download ${link.filename || 'resume'}`;
  return (
    <>
      {restore.dialog}
      <button
        type="button"
        className={compact ? 'btn-icon' : 'btn-outline btn-sm'}
        disabled={busy}
        aria-busy={busy || undefined}
        title={busy ? 'Downloading…' : label}
        aria-label={busy ? 'Downloading…' : label}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          await downloadLinkedResume(link, accountId, offerRestore, interviewId);
          setBusy(false);
        }}
      >
        {busy ? <Spinner size="xs" /> : <Download size={13} aria-hidden />}
        {!compact && (busy ? ' Downloading…' : ' Download')}
      </button>
    </>
  );
}

/**
 * The resume and job an interview is linked to (or why none was found), with Change. List feeds leave out the job
 * description: with `interviewId`, it's loaded on demand.
 */
export default function LinkedResumeCard({
  link,
  accountId,
  loading,
  error,
  interviewId,
  onChange,
}: {
  link?: InterviewResumeLink | null;
  /** The interview's profile: an uploaded resume's file is downloaded from it. */
  accountId: string;
  loading?: boolean;
  error?: boolean;
  interviewId?: string;
  /** Omitted when the choice is made elsewhere (the fixed-resume dropdown). */
  onChange?: () => void;
}) {
  const [jd, setJd] = useState<string | null>(null);
  const [loadingJd, setLoadingJd] = useState(false);
  const [jdFailed, setJdFailed] = useState(false);
  const description = link?.jobDescription ?? jd;

  async function loadJd() {
    if (!interviewId || loadingJd) return;
    setLoadingJd(true);
    setJdFailed(false);
    try {
      const iv = (await api.getInterview(interviewId)) as { resumeLink?: InterviewResumeLink | null };
      setJd(iv.resumeLink?.jobDescription || '');
    } catch {
      // Not "No job description saved": that would say something that isn't known.
      setJdFailed(true);
    } finally {
      setLoadingJd(false);
    }
  }

  const change = onChange && (
    <button type="button" className="link text-sm" onClick={onChange}>
      Change
    </button>
  );
  const title = link?.kind === 'none'
    ? 'No company found'
    : link?.kind === 'fixed' || link?.reason === 'fixed_resume' ? 'Fixed resume' : 'Linked resume';

  return (
    <section
      aria-label="Linked resume"
      className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900/40"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          <FileText size={13} aria-hidden /> {title}
        </h4>
        <span className="flex items-center gap-3">
          {link && !loading && <LinkedResumeDownload link={link} accountId={accountId} />}
          {change}
        </span>
      </div>
      {loading ? (
        <p className="flex items-center gap-1.5 text-muted" role="status"><Spinner size="xs" className="text-sky-600 dark:text-sky-400" /> Loading…</p>
      ) : error || !link ? (
        <p className="text-red-700 dark:text-red-400">Couldn’t load this resume. Change it, or tick No company found.</p>
      ) : link.kind === 'none' ? (
        <p>
          {reasonLabel(link.reason)}
          {link.reasonNote && <span className="text-muted"> · {link.reasonNote}</span>}
        </p>
      ) : (
        <div className="space-y-1.5">
          <p className="text-body">
            {[KIND_LABEL[link.kind], link.filename, shortDay(link.appliedAt), link.promptName && `prompt “${link.promptName}”`]
              .filter(Boolean)
              .join(' · ')}
            {link.linkedBy === 'auto' && <span className="badge badge-neutral ml-2" title="Linked automatically by company name">auto</span>}
          </p>
          <p className="flex flex-wrap items-center gap-2">
            {link.score ? (
              <>
                <TailoredScore m={link.score} />
                <span className="text-xs text-muted">
                  {link.score.missing.length ? `Missing: ${link.score.missing.join(', ')}` : 'Every job term is in the resume'}
                </span>
              </>
            ) : (
              <span className="text-xs text-muted">Not scored</span>
            )}
          </p>
          {safeHref(link.jobUrl) && (
            <a href={safeHref(link.jobUrl)} target="_blank" rel="noreferrer" className="link-inline max-w-full">
              <span className="truncate">{link.jobUrl}</span>
              <ExternalLink size={12} className="shrink-0" aria-hidden />
            </a>
          )}
          {description ? (
            <details>
              <summary className="link cursor-pointer">Job description</summary>
              <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-white p-2 font-sans text-xs text-body dark:bg-zinc-950">
                {description}
              </pre>
            </details>
          ) : interviewId && jdFailed ? (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              Couldn&apos;t load the job description.{' '}
              <button type="button" className="link font-medium" onClick={loadJd} disabled={loadingJd}>Try again</button>
            </p>
          ) : interviewId && jd === null ? (
            <button type="button" className="link inline-flex items-center gap-1.5" onClick={loadJd} disabled={loadingJd} aria-busy={loadingJd || undefined}>
              {loadingJd && <Spinner size="xs" />}
              {loadingJd ? 'Loading job description…' : 'Show job description'}
            </button>
          ) : (
            <p className="text-xs text-muted">
              {link.reason === 'fixed_resume'
                ? 'The app hasn’t read the job at the Job URL, so there’s no job description or score.'
                : 'No job description saved'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
