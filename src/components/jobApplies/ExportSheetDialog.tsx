import { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertCircle, Copy, ExternalLink, ListChecks, Loader2, Sheet } from 'lucide-react';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import Button from '../Button';
import Modal from '../Modal';
import { messageOf, notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';

const GSHEET_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/[\w-]{10,}/;

/** What a dry run says the export will write: application rows ("apply") or the run's Checks tab ("checks"). */
type Preview = {
  sheetUrl: string;
  sheetTitle: string;
  serviceAccount: string | null;
  apply?: api.JobApplyExportResult;
  checks?: { tab: string; jobs: number };
};

type Check =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; result: Preview }
  | { state: 'error'; message: string };

const s = (n: number) => (n === 1 ? '' : 's');

const COUNTS = ['ready', 'readyTemplate', 'readyTailored', 'added', 'waiting', 'needsTailoring', 'tailoring', 'alreadyExported', 'noFile'] as const;

/**
 * Apply rows of jobs from several runs: each run exports its own jobs of the scope,
 * one after the other into the same tab; the counts add up. A run that fails doesn't stop the others (`failed`);
 * throws when every run failed.
 */
async function exportRuns(runIds: string[], body: Parameters<typeof api.exportJobApplySheet>[1]) {
  let out: api.JobApplyExportResult | null = null;
  const failed: unknown[] = [];
  for (const id of runIds) {
    try {
      const r = await api.exportJobApplySheet(id, body);
      out = out ? { ...r, ...Object.fromEntries(COUNTS.map((k) => [k, (out![k] ?? 0) + (r[k] ?? 0)])) } : r;
    } catch (e) {
      failed.push(e);
    }
  }
  if (!out) throw failed[0];
  return { ...out, failed };
}

const partial = (failed: unknown[], runs: number, verb: string) =>
  failed.length > 0 && notify.error(null, `${verb} ${runs - failed.length} of ${runs} runs · ${failed.length} failed: ${messageOf(failed[0], 'unknown error')}`);

async function preview(mode: 'apply' | 'checks', runIds: string[], sheetUrl?: string, scope?: api.JobApplyExportScope): Promise<Preview> {
  if (mode === 'checks') {
    const r = await api.exportJobApplyChecks(runIds[0], { sheetUrl, dryRun: true });
    return { sheetUrl: r.sheetUrl, sheetTitle: r.sheetTitle, serviceAccount: r.serviceAccount, checks: { tab: r.tab, jobs: r.jobs } };
  }
  const r = await exportRuns(runIds, { sheetUrl, dryRun: true, ...scope });
  partial(r.failed, runIds.length, 'Checked');
  return { sheetUrl: r.sheetUrl, sheetTitle: r.sheetTitle, serviceAccount: r.serviceAccount, apply: r };
}

function exportedToast(message: string, sheetUrl: string) {
  toast(
    (t) => (
      <span className="flex items-center gap-3">
        <span>{message}</span>
        <a
          href={safeHref(sheetUrl)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-sky-700 underline dark:text-sky-400"
          onClick={() => toast.dismiss(t.id)}
        >
          Open sheet
        </a>
      </span>
    ),
    { duration: 8000, style: { fontSize: '0.875rem' } },
  );
}

/**
 * Export to the shared Google Sheet. "apply" (step ③): one row per job × profile with a resume to send (Profile,
 * Company Name, Job Title, Job URL, Download Resume, Match Score, Band) to today's "Apply · <date>" tab; jobs waiting for a tailored
 * resume are added by a later export. "checks" (step ② onward): the run's Checks tab, every job with its company, URL,
 * title, posting date, location, clearance, work mode and status, replaced on each export.
 */
export default function ExportSheetDialog({
  open,
  runId,
  onClose,
  onExported,
  mode = 'apply',
  scope,
}: {
  open: boolean;
  /** Several runs (apply mode only): each exports its own jobs of `scope`. */
  runId: string | string[];
  onClose: () => void;
  onExported: () => void;
  mode?: 'apply' | 'checks';
  /** Export only these jobs and profiles (apply mode); omitted = the run's suggested jobs. */
  scope?: api.JobApplyExportScope;
}) {
  const scopeKey = JSON.stringify(scope ?? null);
  const runIds = typeof runId === 'string' ? [runId] : runId;
  const runKey = runIds.join(',');
  const inputId = useId();
  const [sheetUrl, setSheetUrl] = useState('');
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const [saving, setSaving] = useState(false);

  // On open: dry run with the saved link (if any) to prefill it and show the counts.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCheck({ state: 'checking' });
    preview(mode, runIds, undefined, scope)
      .then((result) => {
        if (cancelled) return;
        setSheetUrl(result.sheetUrl);
        setCheck({ state: 'ok', result });
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Could not check the sheet';
        setCheck(message.startsWith('Paste the Google Sheet link') ? { state: 'idle' } : { state: 'error', message });
      });
    return () => {
      cancelled = true;
    };
    // scope is tracked by scopeKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, runKey, mode, scopeKey]);

  // Re-check when the link changes (debounced). A link that isn't a Google Sheet is pointed out once typing pauses,
  // not on the first keystroke.
  const trimmed = sheetUrl.trim();
  useEffect(() => {
    if (!open || !trimmed || (check.state === 'ok' && check.result.sheetUrl === trimmed)) return;
    let cancelled = false;
    if (!GSHEET_RE.test(trimmed)) {
      const timer = window.setTimeout(() => {
        if (!cancelled) setCheck({ state: 'error', message: 'Paste a Google Sheets link (https://docs.google.com/spreadsheets/d/…).' });
      }, 600);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    setCheck({ state: 'checking' });
    const timer = window.setTimeout(() => {
      preview(mode, runIds, trimmed, scope)
        .then((result) => !cancelled && setCheck({ state: 'ok', result }))
        .catch((err) => !cancelled && setCheck({ state: 'error', message: err instanceof Error ? err.message : 'Could not check the sheet' }));
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // check is read only to skip a re-check of the link we just verified
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trimmed, runKey, mode, scopeKey]);

  const exportNow = async () => {
    setSaving(true);
    try {
      if (mode === 'checks') {
        const res = await api.exportJobApplyChecks(runIds[0], { sheetUrl: trimmed });
        exportedToast(`Wrote ${res.jobs} job${s(res.jobs)} to “${res.tab}”`, res.sheetUrl);
      } else {
        const res = await exportRuns(runIds, { sheetUrl: trimmed, ...scope });
        partial(res.failed, runIds.length, 'Exported');
        exportedToast(
          `Added ${res.added} row${s(res.added)} to “${res.tab}”` +
            (res.waiting ? ` · ${res.waiting} wait for tailoring: export again when they’re ready` : ''),
          res.sheetUrl,
        );
      }
      onExported();
      onClose();
    } catch (err) {
      notify.error(err instanceof ApiError ? err.message : err, 'Export failed');
    } finally {
      setSaving(false);
    }
  };

  const ok = check.state === 'ok' ? check.result : null;
  const shareEmail = ok ? ok.serviceAccount : check.state === 'error' ? check.message.match(/[\w.+-]+@[\w-]+\.iam\.gserviceaccount\.com/)?.[0] : null;
  const ready = ok?.apply?.ready ?? 0;
  const sheetLink = ok && (
    <a href={safeHref(ok.sheetUrl)} target="_blank" rel="noopener noreferrer" className="font-medium text-sky-700 hover:underline dark:text-sky-400">
      {ok.sheetTitle || 'your sheet'} <ExternalLink className="inline h-3 w-3" aria-hidden />
    </a>
  );
  const buttonLabel =
    mode === 'checks'
      ? ok?.checks
        ? `Write ${ok.checks.jobs} job${s(ok.checks.jobs)} to the checks tab`
        : 'Write the checks tab'
      : !ok
        ? 'Add rows'
        : ready
          ? `Add ${ready} row${s(ready)}`
          : 'Nothing to add';

  return (
    <Modal open={open} onClose={onClose} busy={saving} title={mode === 'checks' ? 'Export checks to Google Sheet' : 'Export to Google Sheet'}>
      <div className="space-y-4 text-sm">
        <p className="text-zinc-600 dark:text-zinc-400">
          {mode === 'checks' ? (
            <>
              Writes every job in this run to its own tab: company, job URL, title, posting date, location, security clearance,
              remote / hybrid / on-site and status. Exporting again replaces that tab.
            </>
          ) : (
            <>
              Adds one row per job and profile with a resume to send (Profile, Company Name, Job Title, Job URL, Download Resume, Match
              Score, Band) to today’s tab of your shared sheet: the tailored resume when it’s done, otherwise the matching uploaded one. Jobs still
              waiting for a tailored resume are added when you export again after tailoring. To send the same rows to another
              sheet, paste its link: rows are skipped only if they’re already in that sheet.
            </>
          )}
        </p>

        <div className="space-y-1.5">
          <label htmlFor={inputId} className="form-label">
            Shared Google Sheet
          </label>
          <input
            id={inputId}
            className="input"
            type="url"
            placeholder="https://docs.google.com/spreadsheets/d/…"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
          />
          {shareEmail && (
            <p className="hint flex flex-wrap items-center gap-1">
              Share it with <span className="font-mono text-zinc-700 dark:text-zinc-300">{shareEmail}</span> as Editor.
              <button
                type="button"
                className="btn-icon"
                onClick={async () => {
                  // Say "copied" only when it was (the browser can refuse the clipboard).
                  try {
                    await navigator.clipboard.writeText(shareEmail);
                    notify.success('Email copied');
                  } catch {
                    notify.error(null, "Couldn't copy. Select the address and copy it by hand.");
                  }
                }}
                aria-label="Copy the email to share the sheet with"
                title="Copy the email"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
              </button>
            </p>
          )}
        </div>

        <div role="status" className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
          {check.state === 'checking' && (
            <p className="flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking the sheet…
            </p>
          )}
          {check.state === 'idle' && <p className="hint">Paste the link of the sheet to export to. It’s remembered for next time.</p>}
          {check.state === 'error' && (
            <p className="flex items-start gap-2 text-red-700 dark:text-red-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {check.message}
            </p>
          )}
          {ok && (
            <div className="space-y-1">
              {ok.apply && (
                <>
                  <p className="flex items-center gap-2">
                    <Sheet className="h-4 w-4 text-emerald-600" aria-hidden />
                    <span>
                      <span className="font-semibold">{ok.apply.ready}</span> row{s(ok.apply.ready)} to add to tab{' '}
                      <span className="font-medium">“{ok.apply.tab}”</span> in {sheetLink}
                    </span>
                  </p>
                  <ul className="hint list-disc space-y-0.5 pl-9">
                    {ok.apply.readyTemplate != null && ok.apply.ready > 0 && (
                      <li>
                        {ok.apply.readyTemplate} with a template resume · {ok.apply.readyTailored ?? 0} tailored
                      </li>
                    )}
                    {ok.apply.waiting > 0 &&
                      (ok.apply.needsTailoring != null ? (
                        <li>
                          Not added yet: {ok.apply.needsTailoring} should tailor
                          {ok.apply.tailoring ? ` · ${ok.apply.tailoring} tailoring` : ''}. Export again when their resumes are ready
                        </li>
                      ) : (
                        <li>{ok.apply.waiting} wait for tailoring: export again when their resumes are ready</li>
                      ))}
                    {ok.apply.alreadyExported > 0 && <li>{ok.apply.alreadyExported} already in this sheet (skipped)</li>}
                    {ok.apply.noFile > 0 && <li>{ok.apply.noFile} uploaded resumes have no stored PDF to link to</li>}
                  </ul>
                </>
              )}
              {ok.checks && (
                <p className="flex items-center gap-2">
                  <ListChecks className="h-4 w-4 text-sky-600" aria-hidden />
                  <span>
                    <span className="font-semibold">{ok.checks.jobs}</span> job{s(ok.checks.jobs)} to tab{' '}
                    <span className="font-medium">“{ok.checks.tab}”</span> in {sheetLink} (replaced each export)
                  </span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button busy={saving} busyLabel="Exporting…" onClick={() => void exportNow()}
            disabled={!ok || (mode === 'checks' ? !ok.checks?.jobs : ready === 0)}>
            {buttonLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
