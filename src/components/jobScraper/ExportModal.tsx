import { useEffect, useRef, useState } from 'react';
import * as api from '../../api/endpoints';
import { jobScraperExportBody, type JobScraperFilters } from '../../lib/jobScraperFilters';
import { messageOf } from '../../lib/notify';
import Button from '../Button';
import Modal from '../Modal';
import Spinner from '../Spinner';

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
  const [busy, setBusy] = useState<'save' | 'export' | null>(null);
  const [counting, setCounting] = useState(false);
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
    setCounting(true);
    const run = () => api.exportScrapedJobs(body(true, tab ?? undefined))
      .then((r) => { if (live) { setPreview(r); if (tab === null || !tab) setDefaultTab(r.tab); } })
      .catch((e) => { if (live) setError(messageOf(e, 'Could not count jobs')); })
      .finally(() => { if (live) setCounting(false); });
    if (tab === null) {
      void run();
      return () => { live = false; };
    }
    const t = setTimeout(() => void run(), TAB_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [filters, scopeKey, tab, savedUrl, recheck]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveLink() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('save');
    setError('');
    try {
      const next = url.trim();
      await api.saveSheetSettings({ sheetUrl: next });
      setSavedUrl(next);
      onSheetSaved?.();
    } catch (e) {
      setError(messageOf(e, 'Could not save the sheet link'));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('export');
    setError('');
    try {
      const r = await api.exportScrapedJobs(body(false, (tab ?? preview?.tab) || undefined));
      setDone(r);
      onExported();
    } catch (e) {
      setError(messageOf(e, 'Export failed'));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  const shown = needsSave ? null : preview;
  const total = shown ? shown.count + shown.remaining : 0;
  const label = !shown ? 'Export' : shown.remaining > 0 ? `Export ${shown.count} of ${total} jobs` : `Export ${shown.count} jobs`;
  const info = needsSave ? null : preview ?? done;
  const openUrl = done?.tabUrl?.startsWith('https://docs.google.com/') ? done.tabUrl : null;

  return (
    <Modal open onClose={onClose} title="Export to master sheet" size="sm" busy={busy !== null}>
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (needsSave) void saveLink(); else if (shown?.count) void confirm(); }}>
        <div className="space-y-1.5 text-sm">
          <label htmlFor="export-sheet" className="form-label block">Master sheet</label>
          {isAdmin
            ? <input id="export-sheet" type="url" inputMode="url" autoComplete="off" spellCheck={false} className="input w-full" disabled={!!done} value={url}
                onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
            : <p id="export-sheet" className="break-all text-muted">{sheet.sheetUrl}</p>}
          {info?.sheetTitle && <p className="text-muted">{info.sheetTitle}</p>}
          {info?.serviceAccount && <p className="text-xs text-muted">Share with <code className="break-all">{info.serviceAccount}</code> as Editor</p>}
        </div>
        <div className="space-y-1.5 text-sm">
          <label htmlFor="export-tab" className="form-label block">Tab</label>
          <input id="export-tab" className="input w-full" disabled={!!done} placeholder={defaultTab} value={tab ?? preview?.tab ?? ''} onChange={(e) => setTab(e.target.value)} />
          {shown && <p className="text-xs text-muted">{shown.tabExists ? `Exists · ${shown.alreadyInTab ?? 0} of these already in it` : 'New tab'}</p>}
        </div>
        <div role="status">
          {counting && !needsSave && !done && (
            <p className="flex items-center gap-2 text-sm text-muted"><Spinner size="xs" className="text-sky-600 dark:text-sky-400" />Counting the jobs…</p>
          )}
        </div>
        {error && <p role="alert" className="break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        {error && !preview && savedUrl && !needsSave && !done && (
          <Button variant="outline" size="sm" onClick={() => setRecheck((n) => n + 1)}>Check again</Button>
        )}
        {done && (
          <p className="text-sm">
            Added {done.added} rows to {done.tab}
            {openUrl && <> · <a href={openUrl} target="_blank" rel="noopener noreferrer" className="link">Open tab ↗</a></>}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy !== null}>{done ? 'Close' : 'Cancel'}</Button>
          {!done && (needsSave
            ? <Button type="submit" busy={busy === 'save'} busyLabel="Checking…" disabled={!url.trim()}>Save link &amp; check</Button>
            : <Button type="submit" busy={busy === 'export'} busyLabel="Exporting…" disabled={!shown || shown.count === 0}>{label}</Button>)}
        </div>
      </form>
    </Modal>
  );
}
