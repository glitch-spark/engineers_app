import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import { importManualJobs, previewManualImport, type ManualImportPreview } from '../../api/endpoints';
import { messageOf, notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import Modal from '../Modal';

const CANCEL = 'btn-outline text-sm';
const PRIMARY = 'btn btn-primary text-sm';
const PREVIEW_FAILED = "Couldn't read the manual sheet. Try again in a minute.";

/** A 400 says what to fix (e.g. share the sheet with the service account); anything else (404 while a deploy rolls out,
 * 5xx, network) gets a plain message instead of a raw "Not Found". */
const previewError = (e: unknown) => (e instanceof ApiError && e.status === 400 ? messageOf(e, PREVIEW_FAILED) : PREVIEW_FAILED);

/**
 * "Add from manual sheet": a short confirm (which sheet and tabs, how many new rows, which day) before the team's manual
 * sheet's new rows (Status empty) are added to `day`, approved. The result is a toast whose action shows the manual jobs.
 */
export default function ManualImportDialog({ day, onClose, onAdded, onShowManual, onOpenScraper }: {
  day: string;
  onClose: () => void;
  /** After a successful add: refresh the day and sync the approved jobs. */
  onAdded: () => void;
  /** The toast's "Show manual jobs": Source = Manual sheet. */
  onShowManual: () => void;
  /** "Scraper ⚙ → Sheets", where the manual sheet link is set. */
  onOpenScraper: () => void;
}) {
  const [preview, setPreview] = useState<ManualImportPreview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // "Try again" re-reads the sheet
  const mounted = useRef(true); // closed mid-import (X, Esc): a failure goes to a toast instead
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let live = true;
    setError('');
    setPreviewFailed(false);
    previewManualImport(day).then((p) => { if (live) setPreview(p); }, (e) => {
      if (live) { setError(previewError(e)); setPreviewFailed(true); }
    });
    return () => { live = false; };
  }, [day, attempt]);

  async function add() {
    setError('');
    setBusy(true);
    try {
      const r = await importManualJobs(day);
      notify.action(`Added ${r.imported} · ${r.duplicate} already in Engineer · ${r.skipped} bad link`, 'Show manual jobs', onShowManual);
      onAdded();
      onClose();
    } catch (e) {
      if (!mounted.current) return void notify.error(e, 'Could not add the jobs');
      setError(messageOf(e, 'Could not add the jobs'));
      setBusy(false);
    }
  }

  const rows = preview?.openRows ?? 0;
  const n = Math.min(rows, preview?.maxRows ?? rows); // one import takes at most maxRows
  const none = preview?.configured && n === 0;
  const errorLine = error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>;

  return (
    <Modal open onClose={onClose} title="Add from manual sheet" size="sm">
      <div className="space-y-4 text-sm text-body">
        {!preview && !error && <p className="text-muted">Reading the manual sheet…</p>}
        {preview && !preview.configured && (
          <p>
            No manual sheet is set. Set its link in{' '}
            <button type="button" className="link" onClick={() => { onClose(); onOpenScraper(); }}>Scraper ⚙ → Sheets</button>.
          </p>
        )}
        {none && <p>No new rows. Everything in the manual sheet is already imported.</p>}
        {preview?.configured && n > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-muted">Sheet</dt>
            <dd>
              <a className="link" href={safeHref(preview.sheetUrl)} target="_blank" rel="noopener noreferrer">Manual sheet ↗</a>
              {preview.tabs.length > 0 && <> · {preview.tabs.length > 1 ? 'tabs' : 'tab'} {preview.tabs.map((t) => `"${t}"`).join(', ')}</>}
            </dd>
            <dt className="text-muted">New rows</dt>
            <dd><b>{n}</b> (Status is empty){n < rows && <> · {n} of {rows} now; run again for the rest</>}</dd>
            <dt className="text-muted">Adds to</dt>
            <dd>{day} · To tailor (approved)</dd>
          </dl>
        )}
        {errorLine}
        <div className="flex justify-end gap-2">
          {none ? (
            <button type="button" className={PRIMARY} onClick={onClose}>OK</button>
          ) : previewFailed ? (
            <>
              <button type="button" className={CANCEL} onClick={onClose}>Cancel</button>
              <button type="button" className={PRIMARY} onClick={() => setAttempt((a) => a + 1)}>Try again</button>
            </>
          ) : (
            <>
              <button type="button" className={CANCEL} onClick={onClose} disabled={busy}>Cancel</button>
              <button type="button" className={PRIMARY} disabled={busy || !n} onClick={() => void add()}>
                {busy ? 'Adding…' : n ? `Add ${n} ${n === 1 ? 'job' : 'jobs'}` : 'Add jobs'}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
