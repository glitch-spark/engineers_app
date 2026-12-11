import { useEffect, useRef, useState } from 'react';
import { importJobSheet, previewJobSheet, type JobSheetPreview, type JobSheetSource } from '../../api/endpoints';
import { formatDate } from '../../lib/dates';
import { messageOf, notify } from '../../lib/notify';
import Button from '../Button';
import Modal from '../Modal';
import Spinner from '../Spinner';

const TEMPLATE = 'Company,Link,Description\nAcme,https://example.com/jobs/1,Optional description\n';

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'jobs-template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Backup path: import a .xlsx/.csv or link-shared Google Sheet into `day`. `onImported` runs after a successful import. */
export default function ImportSheetDialog({ day, onClose, onImported }: { day: string; onClose: () => void; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [sheetUrl, setSheetUrl] = useState('');
  const [preview, setPreview] = useState<JobSheetPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0); // only the newest preview request may update state
  const mounted = useRef(true); // closed mid-import (X, Esc): a failure goes to a toast instead
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const source: JobSheetSource | null = file ? { file } : sheetUrl.trim() ? { sheetUrl: sheetUrl.trim() } : null;

  async function run(src: JobSheetSource) {
    setError('');
    setPreview(null);
    setBusy('preview');
    const id = ++latest.current;
    try {
      const res = await previewJobSheet(src);
      if (id === latest.current) setPreview(res);
    } catch (e) {
      if (id === latest.current) setError(messageOf(e, 'Could not read the sheet'));
    } finally {
      if (id === latest.current) setBusy(null);
    }
  }

  const pick = (f: File | null | undefined) => {
    if (!f || busy) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      setFile(null);
      setPreview(null);
      setError('Use a .xlsx or .csv file.');
      return;
    }
    setFile(f);
    setSheetUrl('');
    void run({ file: f });
  };

  async function doImport() {
    if (!source || busy) return;
    setError('');
    setBusy('import');
    try {
      const form = new FormData();
      if ('file' in source) form.append('file', source.file);
      else form.append('sheetUrl', source.sheetUrl);
      const res = await importJobSheet(day, form);
      notify.success(`Added ${res.added} to To review · skipped ${res.skipped}`);
      onImported();
      onClose();
    } catch (e) {
      if (!mounted.current) return void notify.error(e, 'Could not import the sheet');
      setError(messageOf(e, 'Could not import the sheet'));
      setBusy(null);
    }
  }

  const duplicates = preview?.duplicates ?? 0;
  const reason = busy ? '' : !source ? 'Add a file or a sheet link to preview it.' : !preview ? 'Preview the sheet first.' : preview.total === 0 ? 'No importable jobs found in this sheet.' : '';

  return (
    <Modal open onClose={onClose} title="Import jobs from a sheet" busy={busy === 'import'}>
      {/* Enter in the link field previews it; once previewed, Enter imports. */}
      <form className="space-y-3" noValidate onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (!file && !preview && sheetUrl.trim()) void run({ sheetUrl: sheetUrl.trim() });
        else if (!reason) void doImport();
      }}>
        <p className="text-sm text-muted">into {formatDate(day)}</p>
        <label
          aria-busy={busy === 'preview' || undefined}
          className={`block cursor-pointer rounded-xl border-2 border-dashed p-5 text-center text-sm transition hover:border-primary [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-sky-600 ${over ? 'border-primary bg-sky-50/40 dark:bg-sky-950/20' : 'border-zinc-200 dark:border-zinc-700'} ${busy ? 'cursor-progress opacity-60' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
        >
          <input ref={input} data-testid="sheet-file" type="file" accept=".xlsx,.csv" className="sr-only" disabled={!!busy}
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          {file ? <span className="break-words font-medium">{file.name}</span> : <>Drop a .xlsx or .csv file here, or <span className="link">browse</span></>}
        </label>
        <div className="space-y-1.5">
          <label htmlFor="sheet-url" className="form-label">Google Sheet link</label>
          <input id="sheet-url" className="input w-full" type="url" inputMode="url" autoComplete="off" spellCheck={false} enterKeyHint="go"
            value={sheetUrl} disabled={!!busy} placeholder="Link-shared Google Sheet"
            onChange={(e) => { setSheetUrl(e.target.value); setFile(null); setPreview(null); setError(''); }}
            onKeyDown={(e) => {
              // The submit button is disabled until a preview exists, so the browser would not submit on Enter.
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || busy || preview || !sheetUrl.trim()) return;
              e.preventDefault();
              void run({ sheetUrl: sheetUrl.trim() });
            }} />
          {sheetUrl.trim() && !preview && (
            <Button variant="outline" size="sm" className="mt-1" busy={busy === 'preview'} busyLabel="Reading the sheet…" disabled={!!busy}
              onClick={() => void run({ sheetUrl: sheetUrl.trim() })}>Preview</Button>
          )}
        </div>
        <p className="text-xs text-muted">
          Sheet format: needs a Link column; Company and Description optional ·{' '}
          <button type="button" className="link" onClick={downloadTemplate}>Download template</button>
        </p>
        <div role="status">
          {busy === 'preview' && file && (
            <p className="flex items-center gap-2 text-sm text-muted"><Spinner size="xs" className="text-sky-600 dark:text-sky-400" />Reading the sheet…</p>
          )}
          {preview && (
            <ul className="text-sm" aria-label="Preview">
              <li>{preview.total} new</li>
              <li>{duplicates} repeated in the sheet</li>
              <li className="text-xs text-muted">Links already on To review are skipped on import</li>
            </ul>
          )}
        </div>
        {error && <p role="alert" className="break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        <p className="text-xs text-muted">Jobs go to To review for the team; they reach To tailor once approved</p>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {reason && <span className="text-xs text-muted">{reason}</span>}
          <Button type="submit" busy={busy === 'import'} busyLabel="Importing…" disabled={!!reason || !!busy}>Import {preview?.total ?? 0} jobs</Button>
        </div>
      </form>
    </Modal>
  );
}
