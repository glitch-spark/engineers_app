import { useEffect, useState } from 'react';
import * as api from '../../api/endpoints';
import { jobScraperExportBody, type JobScraperFilters } from '../../lib/jobScraperFilters';
import { messageOf } from '../../lib/notify';
import Modal from '../Modal';

const TAB_DEBOUNCE_MS = 400;

export default function ExportModal({ filters, sheet, isAdmin, onClose, onExported }: {
  filters: JobScraperFilters; sheet: api.SheetSettings; isAdmin: boolean; onClose: () => void; onExported: () => void;
}) {
  const [url, setUrl] = useState(sheet.sheetUrl);
  const [tab, setTab] = useState<string | null>(null); // null until the user edits it: the server picks the default
  const [preview, setPreview] = useState<api.ExportResult | null>(null);
  const [done, setDone] = useState<api.ExportResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const urlChanged = url.trim() !== sheet.sheetUrl;

  useEffect(() => {
    if (!sheet.sheetUrl) return; // no saved link: the server can't dry-run
    let live = true;
    setPreview(null);
    setError('');
    const run = () => api.exportScrapedJobs(jobScraperExportBody(filters, 'day', true, tab ?? undefined))
      .then((r) => { if (live) setPreview(r); })
      .catch((e) => { if (live) setError(messageOf(e, 'Could not count jobs')); });
    if (tab === null) {
      run();
      return () => { live = false; };
    }
    const t = setTimeout(run, TAB_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [filters, tab, sheet.sheetUrl]);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      if (isAdmin && urlChanged) await api.saveSheetSettings({ ...sheet, sheetUrl: url.trim() });
      const r = await api.exportScrapedJobs(jobScraperExportBody(filters, 'day', false, tab ?? preview?.tab));
      setDone(r);
      onExported();
    } catch (e) {
      setError(messageOf(e, 'Export failed'));
    } finally {
      setBusy(false);
    }
  }

  const total = preview ? preview.count + preview.remaining : 0;
  const label = !preview ? 'Export' : preview.remaining > 0 ? `Export ${preview.count} of ${total} jobs` : `Export ${preview.count} jobs`;
  // A newly entered link can't be dry-run until it is saved, so let an admin export without a count.
  const ready = preview ? preview.count > 0 : isAdmin && !sheet.sheetUrl && !!url.trim();
  const info = preview ?? done;

  return (
    <Modal open onClose={onClose} title="Export to master sheet" size="sm">
      <div className="space-y-4">
        <div className="space-y-1 text-sm">
          <label htmlFor="export-sheet" className="font-medium">Master sheet</label>
          {isAdmin
            ? <input id="export-sheet" className="input w-full" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
            : <p id="export-sheet" className="break-all text-muted">{sheet.sheetUrl}</p>}
          {info?.sheetTitle && <p className="text-muted">{info.sheetTitle}</p>}
          {info?.serviceAccount && <p className="text-xs text-muted">Share with <code>{info.serviceAccount}</code> as Editor</p>}
        </div>
        <div className="space-y-1 text-sm">
          <label htmlFor="export-tab" className="font-medium">Tab</label>
          <input id="export-tab" className="input w-full" value={tab ?? preview?.tab ?? ''} onChange={(e) => setTab(e.target.value)} />
          {preview && <p className="text-xs text-muted">{preview.tabExists ? `Exists · ${preview.alreadyInTab ?? 0} of these already in it` : 'New tab'}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {done && (
          <p className="text-sm">
            Added {done.added} rows to {done.tab}
            {done.tabUrl && <> · <a href={done.tabUrl} target="_blank" rel="noopener noreferrer" className="underline">Open tab ↗</a></>}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {!done && <button type="button" className="btn btn-primary" disabled={busy || !ready} onClick={confirm}>{label}</button>}
        </div>
      </div>
    </Modal>
  );
}
