import { useEffect, useRef, useState } from 'react';
import * as api from '../../api/endpoints';
import { jobScraperExportBody, type JobScraperFilters } from '../../lib/jobScraperFilters';
import { messageOf } from '../../lib/notify';
import Modal from '../Modal';

/** Day page scope: the day and its current filters (strings, no paging). */
export type DayScope = { day: string; filters: Record<string, string> };

const TAB_DEBOUNCE_MS = 400;

export default function ExportModal({ filters, dayScope, sheet, isAdmin, onClose, onExported, onSheetSaved }: {
  filters?: JobScraperFilters; dayScope?: DayScope; sheet: api.SheetSettings; isAdmin: boolean; onClose: () => void; onExported: () => void;
  onSheetSaved?: () => void;
}) {
  const [url, setUrl] = useState(sheet.sheetUrl);
  const [savedUrl, setSavedUrl] = useState(sheet.sheetUrl);
  const [tab, setTab] = useState<string | null>(null); // null until the user edits it: the server picks the default
  const [preview, setPreview] = useState<api.ExportResult | null>(null);
  const [done, setDone] = useState<api.ExportResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [defaultTab, setDefaultTab] = useState(''); // the server's default tab, kept while a re-check is pending
  const [recheck, setRecheck] = useState(0); // bumped by "Check again" to re-run the dry run
  const inFlight = useRef(false);
  const scopeKey = JSON.stringify(dayScope ?? null);
  const body = (dryRun: boolean, t?: string): api.ExportBody => dayScope
    ? { target: 'day', day: dayScope.day, filters: dayScope.filters, ...(dryRun && { dryRun }), ...(t && { tab: t }) }
    : jobScraperExportBody(filters!, 'day', dryRun, t);
  // An admin's changed (or first) link is checked via a save + dry run before any export.
  const needsSave = isAdmin && (!savedUrl || url.trim() !== savedUrl);

  useEffect(() => {
    if (!savedUrl) return; // no saved link: the server can't dry-run
    let live = true;
    setPreview(null);
    setError('');
    const run = () => api.exportScrapedJobs(body(true, tab ?? undefined))
      .then((r) => { if (live) { setPreview(r); if (tab === null || !tab) setDefaultTab(r.tab); } })
      .catch((e) => { if (live) setError(messageOf(e, 'Could not count jobs')); });
    if (tab === null) {
      run();
      return () => { live = false; };
    }
    const t = setTimeout(run, TAB_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [filters, scopeKey, tab, savedUrl, recheck]);

  async function saveLink() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const next = url.trim();
      await api.saveSheetSettings({ ...sheet, sheetUrl: next });
      setSavedUrl(next);
      onSheetSaved?.();
    } catch (e) {
      setError(messageOf(e, 'Could not save the sheet link'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await api.exportScrapedJobs(body(false, (tab ?? preview?.tab) || undefined));
      setDone(r);
      onExported();
    } catch (e) {
      setError(messageOf(e, 'Export failed'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const shown = needsSave ? null : preview;
  const total = shown ? shown.count + shown.remaining : 0;
  const label = !shown ? 'Export' : shown.remaining > 0 ? `Export ${shown.count} of ${total} jobs` : `Export ${shown.count} jobs`;
  const info = needsSave ? null : preview ?? done;
  const openUrl = done?.tabUrl?.startsWith('https://docs.google.com/') ? done.tabUrl : null;

  return (
    <Modal open onClose={onClose} title="Export to master sheet" size="sm">
      <div className="space-y-4">
        <div className="space-y-1 text-sm">
          <label htmlFor="export-sheet" className="font-medium">Master sheet</label>
          {isAdmin
            ? <input id="export-sheet" className="input w-full" disabled={!!done} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
            : <p id="export-sheet" className="break-all text-muted">{sheet.sheetUrl}</p>}
          {info?.sheetTitle && <p className="text-muted">{info.sheetTitle}</p>}
          {info?.serviceAccount && <p className="text-xs text-muted">Share with <code>{info.serviceAccount}</code> as Editor</p>}
        </div>
        <div className="space-y-1 text-sm">
          <label htmlFor="export-tab" className="font-medium">Tab</label>
          <input id="export-tab" className="input w-full" disabled={!!done} placeholder={defaultTab} value={tab ?? preview?.tab ?? ''} onChange={(e) => setTab(e.target.value)} />
          {shown && <p className="text-xs text-muted">{shown.tabExists ? `Exists · ${shown.alreadyInTab ?? 0} of these already in it` : 'New tab'}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {error && !preview && savedUrl && !needsSave && !done && (
          <button type="button" className="btn" onClick={() => setRecheck((n) => n + 1)}>Check again</button>
        )}
        {done && (
          <p className="text-sm">
            Added {done.added} rows to {done.tab}
            {openUrl && <> · <a href={openUrl} target="_blank" rel="noopener noreferrer" className="underline">Open tab ↗</a></>}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {!done && (needsSave
            ? <button type="button" className="btn btn-primary" disabled={busy || !url.trim()} onClick={saveLink}>Save link &amp; check</button>
            : <button type="button" className="btn btn-primary" disabled={busy || !shown || shown.count === 0} onClick={confirm}>{label}</button>)}
        </div>
      </div>
    </Modal>
  );
}
