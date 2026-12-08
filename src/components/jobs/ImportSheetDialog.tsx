import { useRef, useState } from 'react';
import { importJobSheet, previewJobSheet, type JobSheetPreview, type JobSheetSource } from '../../api/endpoints';
import { dayLabel } from '../../lib/jobsDay';
import { messageOf, notify } from '../../lib/notify';
import Modal from '../Modal';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0); // only the newest preview request may update state

  const source: JobSheetSource | null = file ? { file } : sheetUrl.trim() ? { sheetUrl: sheetUrl.trim() } : null;

  async function run(src: JobSheetSource) {
    setError('');
    setPreview(null);
    setBusy(true);
    const id = ++latest.current;
    try {
      const res = await previewJobSheet(src);
      if (id === latest.current) setPreview(res);
    } catch (e) {
      if (id === latest.current) setError(messageOf(e, 'Could not read the sheet'));
    } finally {
      if (id === latest.current) setBusy(false);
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
    if (!source) return;
    setError('');
    setBusy(true);
    try {
      const form = new FormData();
      if ('file' in source) form.append('file', source.file);
      else form.append('sheetUrl', source.sheetUrl);
      const res = await importJobSheet(day, form);
      notify.success(`Imported ${res.added} · skipped ${res.skipped}`);
      onImported();
      onClose();
    } catch (e) {
      setError(messageOf(e, 'Could not import the sheet'));
      setBusy(false);
    }
  }

  const duplicates = preview?.duplicates ?? 0;
  const reason = busy ? 'Working...' : !source ? 'Add a file or a sheet link to preview it.' : !preview ? 'Preview the sheet first.' : preview.total === 0 ? 'No importable jobs found in this sheet.' : '';

  return (
    <Modal open onClose={onClose} title="Import jobs from a sheet">
      <div className="space-y-3">
        <p className="text-sm text-muted">into {dayLabel(day)}</p>
        <label
          className={`block cursor-pointer rounded-xl border-2 border-dashed p-5 text-center text-sm transition hover:border-primary [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-sky-600 ${over ? 'border-primary bg-sky-50/40 dark:bg-sky-950/20' : 'border-zinc-200 dark:border-zinc-700'}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
        >
          <input ref={input} data-testid="sheet-file" type="file" accept=".xlsx,.csv" className="sr-only" disabled={busy}
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          {file ? <span className="font-medium">{file.name}</span> : <>Drop a .xlsx or .csv file here, or <span className="link">browse</span></>}
        </label>
        <div>
          <label htmlFor="sheet-url" className="text-sm font-medium">Google Sheet link</label>
          <input id="sheet-url" className="input w-full" value={sheetUrl} disabled={busy} placeholder="Link-shared Google Sheet"
            onChange={(e) => { setSheetUrl(e.target.value); setFile(null); setPreview(null); setError(''); }} />
          {sheetUrl.trim() && !preview && <button type="button" className="btn mt-2" disabled={busy} onClick={() => void run({ sheetUrl: sheetUrl.trim() })}>Preview</button>}
        </div>
        <p className="text-xs text-muted">
          Sheet format: needs a Link column; Company and Description optional ·{' '}
          <button type="button" className="link" onClick={downloadTemplate}>Download template</button>
        </p>
        {preview && (
          <ul className="text-sm" aria-label="Preview">
            <li>{preview.total} new</li>
            <li>{duplicates} repeated in the sheet</li>
            <li className="text-xs text-muted">Links already in this day are skipped on import</li>
          </ul>
        )}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <p className="text-xs text-muted">Only you see imported jobs</p>
        <div className="flex items-center justify-end gap-3">
          {reason && <span className="text-xs text-muted">{reason}</span>}
          <button type="button" className="btn btn-primary" disabled={!!reason} onClick={() => void doImport()}>Import {preview?.total ?? 0} jobs</button>
        </div>
      </div>
    </Modal>
  );
}
