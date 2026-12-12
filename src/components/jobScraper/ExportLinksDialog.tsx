import { useId, useRef, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { friendlyMessage, notify } from '../../lib/notify';
import Button from '../Button';
import Modal from '../Modal';
import { InlineError } from '../states';
import { useModalDiscardGuard } from '../useModalDiscardGuard';

// same rule as the server (app/job_apply/gsheet.py): an id of 10+ letters, digits, - or _
const SHEET_LINK = /^(https:\/\/)?docs\.google\.com\/spreadsheets\/(u\/\d+\/)?d\/[A-Za-z0-9_-]{10,}/i;

/** The link's problem, or '' when it's usable (validated after interaction: on blur and on submit). */
export function sheetLinkProblem(value: string): string {
  const v = value.trim();
  if (!v) return 'Error: paste the link of a Google Sheet.';
  if (/\/spreadsheets\/(u\/\d+\/)?d\/e\//i.test(v)) return "Error: that's a published, read-only link. Paste the sheet's own link from the address bar.";
  if (!SHEET_LINK.test(v)) return 'Error: paste a Google Sheets link, like https://docs.google.com/spreadsheets/d/…';
  return '';
}

const fmt = (n: number) => n.toLocaleString();
const jobs = (n: number) => `${fmt(n)} ${n === 1 ? 'job' : 'jobs'}`;

/**
 * To review's "Export to sheet": the jobs' company name and link go to any Google Sheet the person pastes, in its
 * "<day> - unknown sized company" tab (Company | URL); links already in that tab are skipped. Nothing is remembered.
 * Which jobs: the ticked ones, or (`filters`, the day list's filters) every job of the day matching them, all pages
 * and company groups included; the server counts those first.
 */
export default function ExportLinksDialog({ day, ids, filters, serviceAccount, onClose }: {
  day: string; ids: string[]; filters?: Record<string, string>; serviceAccount: string | null; onClose: () => void;
}) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState(''); // shown after the field was left or a submit was tried
  const [serverError, setServerError] = useState('');
  const [scope, setScope] = useState<'selected' | 'all'>('selected');
  const tab = `${day} - unknown sized company`;
  // every matching job: a dry run counts them (the sheet isn't touched)
  const counted = useSWR(filters ? ['export-links-count', day, JSON.stringify(filters)] : null,
    () => api.exportCompanyLinks(day, { filters, dryRun: true }), { revalidateOnFocus: false, shouldRetryOnError: false });
  const allCount = counted.data?.count;
  // the choice only matters when more jobs match than are ticked
  const offerAll = !!filters && (allCount === undefined || allCount > ids.length);
  const useAll = offerAll && scope === 'all';
  const n = useAll ? allCount ?? 0 : ids.length;

  const exportLinks = useAsyncAction((sheetUrl: string) => api.exportCompanyLinks(day, useAll ? { sheetUrl, filters } : { sheetUrl, ids }), {
    error: false,
    onError: (e) => setServerError(friendlyMessage(e, "Couldn't export to the sheet")),
    onSuccess: (r) => {
      const already = (r.alreadyInTab ? ` · ${r.alreadyInTab} already there` : '') + (r.capped ? ' · only the first 2,000 matching jobs' : '');
      notify.link(`Added ${r.added} ${r.added === 1 ? 'company' : 'companies'} to “${r.tab}”${already}`, 'Open sheet', r.tabUrl,
        { duration: 8000 });
      onClose();
    },
  });
  const [requestClose, discardDialog] = useModalDiscardGuard(link.trim() !== '', onClose, { open: true, busy: exportLinks.pending });

  function submit(e: FormEvent) {
    e.preventDefault();
    const p = sheetLinkProblem(link);
    setProblem(p);
    setServerError('');
    if (p) {
      field.current?.focus();
      return;
    }
    if (useAll && !allCount) return; // still counting, or the count failed (its error and Retry are shown)
    void exportLinks.run(link.trim());
  }

  const hintId = `${formId}-hint`;
  const errorId = `${formId}-error`;
  return (
    <>
      <Modal open onClose={requestClose} title="Export to sheet" size="sm" busy={exportLinks.pending} initialFocus={field}
        footer={
          <>
            <Button variant="outline" onClick={requestClose} disabled={exportLinks.pending}>Cancel</Button>
            <Button type="submit" form={`${formId}-form`} busy={exportLinks.pending} busyLabel="Exporting…"
              disabled={useAll && !allCount}>
              {useAll && allCount === undefined ? 'Export all matching' : `Export ${jobs(n)}`}
            </Button>
          </>
        }>
        <form id={`${formId}-form`} className="space-y-3" onSubmit={submit} noValidate>
          <p className="text-sm text-body">
            Adds each job&rsquo;s company name and link to the tab <strong>{tab}</strong> (columns Company | URL). Links
            already in that tab are skipped.
          </p>
          {serverError && <p role="alert" className="alert-error break-words">{serverError}</p>}
          {offerAll && (
            <fieldset>
              <legend className="form-label mb-1 block">Which jobs</legend>
              <div className="grid gap-2">
                <label className={`choice-card flex items-center gap-2 px-3 py-2 text-sm text-zinc-800 dark:text-zinc-100 ${scope === 'selected' ? 'choice-card-selected' : ''}`}>
                  <input type="radio" name={`${formId}-scope`} value="selected" checked={scope === 'selected'}
                    onChange={() => setScope('selected')} className="accent-sky-600" />
                  The {jobs(ids.length)} selected
                </label>
                <label className={`choice-card flex items-center gap-2 px-3 py-2 text-sm text-zinc-800 dark:text-zinc-100 ${scope === 'all' ? 'choice-card-selected' : ''}`}>
                  <input type="radio" name={`${formId}-scope`} value="all" checked={scope === 'all'}
                    onChange={() => setScope('all')} className="accent-sky-600" />
                  <span>
                    {allCount === undefined
                      ? <>All jobs matching the filters{!counted.error && <span className="text-muted" role="status"> (counting…)</span>}</>
                      : <>All {jobs(allCount)} matching the filters{counted.data?.capped && <span className="text-muted"> (the first {fmt(allCount)})</span>}</>}
                    <span className="block text-xs text-muted">Every page and company group of this day, not only the rows shown.</span>
                  </span>
                </label>
              </div>
              {counted.error && (
                <InlineError className="mt-2" title="Couldn't count the matching jobs" error={counted.error}
                  onRetry={() => void counted.mutate()} retrying={counted.isValidating} />
              )}
            </fieldset>
          )}
          <div>
            <label htmlFor={`${formId}-link`} className="form-label mb-1 block">
              Google Sheet link <span className="text-red-700 dark:text-red-400" aria-hidden>*</span>
            </label>
            {/* hint above the field so a phone keyboard or autofill doesn't cover it */}
            <p id={hintId} className="hint mb-1 break-words">
              {serviceAccount
                ? <>Share the sheet with <span className="font-mono">{serviceAccount}</span> as Editor first.</>
                : 'The sheet must be shared with the app’s Google account as Editor.'}
            </p>
            <input
              ref={field}
              id={`${formId}-link`}
              className="input w-full"
              type="url"
              inputMode="url"
              enterKeyHint="go"
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="https://docs.google.com/spreadsheets/d/…"
              value={link}
              onChange={(e) => { setLink(e.target.value); if (problem) setProblem(sheetLinkProblem(e.target.value)); }}
              onBlur={() => { if (link.trim()) setProblem(sheetLinkProblem(link)); }}
              aria-required
              aria-invalid={problem ? true : false}
              aria-describedby={[hintId, problem ? errorId : ''].filter(Boolean).join(' ')}
            />
            {problem && <p id={errorId} className="mt-1 text-xs text-red-700 dark:text-red-400">{problem}</p>}
          </div>
        </form>
      </Modal>
      {discardDialog}
    </>
  );
}
