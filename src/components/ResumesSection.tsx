import { useEffect, useId, useRef, useState } from 'react';
import { Download, Eye, FileText, Trash2, Upload } from 'lucide-react';
import * as api from '../api/endpoints';
import Button from './Button';
import Spinner from './Spinner';
import { useConfirmDialog } from './useConfirmDialog';
import { formatDate } from '../lib/dates';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import { MAX_RESUME_BYTES, parseResume } from '../lib/resumeParser';
import { openResumeInNewTab } from '../lib/resumeViewer';
import { safeHref } from '../lib/safeHref';

/** Mirrors the backend limits in app/routers/accounts.py. */
const MAX_RESUMES = 20;
const MAX_FILE_BYTES = 10_000_000;
const MIN_WORDS = 50;
const ACCEPT = '.pdf,.txt,.md';

interface StoredResume {
  id: string;
  filename: string;
  markdown: string;
  uploadedAt?: string;
  /** Set when the original file is stored in S3. */
  s3Key?: string | null;
}

function toResumes(raw: unknown): StoredResume[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => ({
      id: String(r.id ?? ''),
      filename: String(r.filename ?? 'resume'),
      markdown: String(r.markdown ?? ''),
      uploadedAt: typeof r.uploadedAt === 'string' ? r.uploadedAt : undefined,
      s3Key: typeof r.s3Key === 'string' ? r.s3Key : null,
    }));
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** "Dec 11, 2026" for the upload time (a naive-UTC timestamp from the server). */
function formatUploaded(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? '' : formatDate(d);
}

/**
 * The profile's fixed resumes (text extracted in the browser from PDF/TXT/MD): Job Applies scores each job against
 * them and sends the best one as is when it scores above the run's minimum. Uploads go one file at a time (text on
 * the profile, original file in S3 when configured); deletes save the remaining list, and the server removes the
 * deleted resume's S3 file. The page loads the profile; every save hands the server's copy back through `onSaved`.
 */
export default function ResumesSection({ accountId, initial, onSaved }: {
  accountId: string;
  initial: unknown[] | null | undefined;
  onSaved: (doc: Record<string, unknown>) => void;
}) {
  const inputId = useId();
  const resumes = toResumes(initial);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [confirm, confirmDialog] = useConfirmDialog();
  const listRef = useRef<HTMLUListElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const { run: upload, pending: uploading } = useAsyncAction(
    async (files: File[]) => {
      const errors: string[] = [];
      let current = resumes;
      let added = 0;
      let replaced = 0;
      setProgress({ done: 0, total: files.length });
      try {
        for (const [i, file] of files.entries()) {
          setProgress({ done: i, total: files.length });
          if (file.size > MAX_FILE_BYTES) {
            errors.push(`${file.name}: file is larger than 10 MB.`);
            continue;
          }
          const replacing = current.some((r) => r.filename.toLowerCase() === file.name.toLowerCase());
          if (!replacing && current.length >= MAX_RESUMES) {
            errors.push(`${file.name}: a profile can hold at most ${MAX_RESUMES} resumes.`);
            continue;
          }
          try {
            const parsed = await parseResume(file);
            if (wordCount(parsed.markdown) < MIN_WORDS) {
              errors.push(`${file.name}: almost no text found. It looks scanned or image-only; export a text PDF instead.`);
              continue;
            }
            const saved = await api.uploadAccountResume(accountId, file, parsed.markdown);
            current = toResumes(saved.resumes);
            onSaved(saved);
            if (replacing) replaced++;
            else added++;
          } catch (err) {
            errors.push(`${file.name}: ${err instanceof Error ? err.message : 'could not read this file'}`);
          }
        }
      } finally {
        setProgress(null);
      }
      if (added || replaced) {
        notify.success(
          [added && `${added} resume${added === 1 ? '' : 's'} added`, replaced && `${replaced} replaced`].filter(Boolean).join(', '),
        );
      }
      setProblems(errors);
    },
    { error: "Couldn't upload the resumes" },
  );

  // The original file opens in a new tab. The tab is opened during the click (so the popup blocker allows it, and a
  // block can be told), then pointed at the signed link once it arrives.
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const { run: download } = useAsyncAction(
    async (r: StoredResume) => {
      const win = window.open('about:blank', '_blank');
      if (!win) throw new Error('Your browser blocked the new tab. Allow pop-ups for this site to download the original file.');
      win.opener = null;
      setDownloadingId(r.id);
      try {
        const { url } = await api.getAccountResumeFileUrl(accountId, r.id);
        const href = safeHref(url);
        if (!href) throw new Error('The file link is not a web address');
        win.location.href = href;
      } catch (err) {
        win.close();
        throw err;
      } finally {
        setDownloadingId(null);
      }
    },
    { error: "Couldn't download the original file" },
  );

  function view(r: StoredResume) {
    try {
      openResumeInNewTab(r.filename, r.markdown);
    } catch (err) {
      notify.error(err, "Couldn't open the resume");
    }
  }

  /** After a delete: the next resume's Delete takes the focus once the list has caught up (else the title). */
  const focusAfterDelete = useRef<{ removed: string; next?: string } | null>(null);
  useEffect(() => {
    const pending = focusAfterDelete.current;
    if (!pending || toResumes(initial).some((r) => r.id === pending.removed)) return;
    focusAfterDelete.current = null;
    const next = pending.next ? listRef.current?.querySelector<HTMLElement>(`[data-resume-id="${pending.next}"] [data-row-delete]`) : null;
    (next ?? titleRef.current)?.focus();
  }, [initial]);

  async function remove(r: StoredResume) {
    const rest = resumes.filter((x) => x.id !== r.id);
    const result: { saved?: Record<string, unknown> } = {};
    const ok = await confirm({
      title: 'Delete resume?',
      body: <p>"{r.filename}" will be removed from this profile. Past Auto apply runs keep their scores.</p>,
      confirmLabel: 'Delete resume',
      action: async () => {
        result.saved = await api.updateAccount(accountId, {
          resumes: rest.map((x) => ({ ...(x.id ? { id: x.id } : {}), filename: x.filename, markdown: x.markdown })),
        });
      },
    });
    const saved = result.saved;
    if (!ok || !saved) return;
    // Let the dialog close (and hand the focus back to this row) before the row leaves the list; the effect above
    // then moves the focus to the next resume.
    await new Promise((resolve) => setTimeout(resolve));
    const ids = resumes.map((x) => x.id);
    const at = ids.indexOf(r.id);
    focusAfterDelete.current = { removed: r.id, next: ids[at + 1] ?? ids[at - 1] };
    onSaved(saved);
    notify.success('Resume deleted');
  }

  const full = resumes.length >= MAX_RESUMES;
  const uploadDisabled = uploading || full;
  // The file input sits inside the button-styled label, so the label shows its keyboard focus.
  const uploadControl = (
    <label
      className={`btn btn-sm relative shrink-0 [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-sky-600 [&:has(:focus-visible)]:ring-offset-2 dark:[&:has(:focus-visible)]:ring-sky-400 dark:[&:has(:focus-visible)]:ring-offset-zinc-950 ${
        uploadDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      }`}
      aria-busy={uploading || undefined}
      title={full ? `A profile can hold at most ${MAX_RESUMES} resumes` : undefined}
    >
      {uploading ? <Spinner size="xs" /> : <Upload className="h-4 w-4" aria-hidden />}
      {progress ? `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : 'Upload PDFs'}
      <input
        id={inputId}
        type="file"
        accept={ACCEPT}
        multiple
        disabled={uploadDisabled}
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) void upload(files);
        }}
      />
    </label>
  );
  const problemList = problems.length > 0 && (
    <ul role="alert" className="alert-error space-y-1 [overflow-wrap:anywhere]">
      {problems.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );

  // None: the whole section is one line (most profiles use fixed resumes or tailoring, not both).
  if (resumes.length === 0) {
    return (
      <section className="panel space-y-3 px-6 py-4" aria-labelledby={`${inputId}-title`}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={`${inputId}-title`} ref={titleRef} tabIndex={-1} className="card-title focus:outline-none">Fixed resumes</h2>
          <span className="text-sm text-muted">No fixed resumes.</span>
          {uploadControl}
        </div>
        {problemList}
        {confirmDialog}
      </section>
    );
  }

  return (
    <section className="panel space-y-3 p-6" aria-labelledby={`${inputId}-title`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`${inputId}-title`} ref={titleRef} tabIndex={-1} className="card-title focus:outline-none">Fixed resumes</h2>
          <p className="text-xs text-muted">Sent as is when one scores above the Auto apply run's minimum.</p>
        </div>
        {uploadControl}
      </div>
      <p className="hint">
        PDF (text, not scanned), TXT or MD · up to {MAX_RESUMES} per profile, {Math.round(MAX_RESUME_BYTES / 1000)} KB of text each.
        Uploading a file with an existing name replaces it.
      </p>

      {problemList}

      <ul ref={listRef} className="row-divider rounded-xl border border-zinc-200/80 dark:border-zinc-700/30">
        {resumes.map((r) => (
          <li key={r.id} data-resume-id={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <FileText className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-800 dark:text-zinc-100" title={r.filename}>
              {r.filename}
            </span>
            <span className="hint tabular-nums">{wordCount(r.markdown).toLocaleString()} words</span>
            {r.uploadedAt && <span className="hint">{formatUploaded(r.uploadedAt)}</span>}
            <button
              type="button"
              className="btn-icon"
              onClick={() => view(r)}
              aria-label={`View text of ${r.filename}`}
              title="View extracted text"
            >
              <Eye className="h-4 w-4" aria-hidden />
            </button>
            {r.s3Key && (
              <Button
                variant="icon"
                icon={<Download className="h-4 w-4" aria-hidden />}
                busy={downloadingId === r.id}
                onClick={() => void download(r)}
                aria-label={`Download original ${r.filename}`}
                title="Download the original file"
              />
            )}
            <button
              type="button"
              className="btn-icon"
              data-row-delete=""
              onClick={() => void remove(r)}
              disabled={uploading}
              aria-label={`Delete ${r.filename}`}
              title="Delete resume"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {confirmDialog}
    </section>
  );
}
