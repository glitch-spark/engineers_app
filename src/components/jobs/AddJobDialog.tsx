import { useEffect, useRef, useState } from 'react';
import {
  addJob, getJobRow, importJobSheet, previewJobSheet, tailorJobApplyRow, updateJobApplyRowInfo,
  type JobRowItem, type JobSheetPreview, type JobSheetSource,
} from '../../api/endpoints';
import { messageOf, notify } from '../../lib/notify';
import Modal from '../Modal';
import Tabs from '../Tabs';

const POLL_MS = 2000;
const POLL_TRIES = 30; // ~60 s, then give up
const NEEDS_DESCRIPTION = 'needs description';
const TAILORABLE = ['needs_tailor', 'low'];
const HTTP = /^https?:\/\/\S+$/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Unscored rows show every profile as not_eligible with no top score and no checks; scoring (or a fetch failure) ends that.
const settled = (r: JobRowItem) => r.checks.length > 0 || r.topScore !== null || r.profiles.some((p) => p.state !== 'not_eligible');

/** Add one job by link (optionally tailor it right away) or import a sheet into `day`; `onAdded` runs once something was added. */
export default function AddJobDialog({ open, day, onClose, onAdded }: { open: boolean; day: string; onClose: () => void; onAdded: (day: string) => void }) {
  const [tab, setTab] = useState('link');
  const [url, setUrl] = useState('');
  const [company, setCompany] = useState('');
  const [description, setDescription] = useState('');
  const [rowId, setRowId] = useState<string | null>(null); // set once the backend says it needs the description
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<JobSheetPreview | null>(null);
  const [added, setAdded] = useState<string | null>(null); // resolved day once something was added
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const needsDescription = rowId !== null;
  const finish = (d = added ?? day) => { onAdded(d); onClose(); };

  /** Poll the row until it is scored (or needs a description); null after the bounded wait. */
  async function waitScored(id: string): Promise<JobRowItem | null> {
    for (let i = 0; i < POLL_TRIES && alive.current; i++) {
      if (i) await sleep(POLL_MS);
      if (!alive.current) return null;
      const row = await getJobRow(id);
      if (settled(row)) return row;
    }
    return null;
  }

  async function submit(tailor: boolean) {
    const link = url.trim();
    const text = description.trim();
    if (!HTTP.test(link)) return setError('Enter a link starting with http:// or https://');
    if (needsDescription && !text) return setError('This job could not be read: paste its description.');
    setError('');
    setBusy(true);
    try {
      let id = rowId;
      let added = day;
      if (id) await updateJobApplyRowInfo(id, { jdText: text });
      else {
        const res = await addJob(day, { url: link, company: company.trim() || undefined, description: text || undefined });
        id = res.rowId;
        added = res.day;
        setAdded(res.day);
      }
      let row: JobRowItem | null = null;
      if (tailor || !text) {
        row = await waitScored(id);
        if (!alive.current) return;
        if (row?.checks.includes(NEEDS_DESCRIPTION)) {
          setRowId(id);
          setError('Could not read this job from its link: paste its description to continue.');
          return;
        }
        if (!row) notify.warn('Still reading this job after a minute. It was added; tailor it from the table once it is scored.');
      }
      if (tailor && row) {
        const ids = row.profiles.filter((p) => TAILORABLE.includes(p.state) && !p.appliedAt).map((p) => p.accountId);
        const res = await Promise.allSettled(ids.map((accountId) => tailorJobApplyRow(id, { accountId })));
        const failed = res.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failed.length) notify.error(failed[0].reason, `Could not tailor ${failed.length} profile(s)`);
        else notify.info(ids.length ? `Tailoring started for ${ids.length} profile(s)` : 'Nothing to tailor for this job');
      }
      finish(added);
    } catch (e) {
      if (alive.current) setError(messageOf(e, 'Could not add the job'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const source: JobSheetSource | null = file ? { file } : sheetUrl.trim() ? { sheetUrl: sheetUrl.trim() } : null;

  async function runPreview() {
    if (!source) return;
    setError('');
    setBusy(true);
    try {
      setPreview(await previewJobSheet(source));
    } catch (e) {
      setError(messageOf(e, 'Could not read the sheet'));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!source) return;
    setError('');
    setBusy(true);
    try {
      const form = new FormData();
      if ('file' in source) form.append('file', source.file);
      else form.append('sheetUrl', source.sheetUrl);
      const res = await importJobSheet(day, form);
      setAdded(res.day);
      setResult(res);
    } catch (e) {
      setError(messageOf(e, 'Could not import the sheet'));
    } finally {
      setBusy(false);
    }
  }

  const close = () => (added && (!result || result.added) ? finish() : onClose());

  return (
    <Modal open={open} onClose={close} title="Add job">
      <Tabs tabs={[{ key: 'link', label: 'By link' }, { key: 'sheet', label: 'Import sheet (backup)' }]} value={tab} onChange={(k) => { setTab(k); setError(''); }}>
        {tab === 'link' ? (
          <div key="link" className="space-y-3">
            <div>
              <label htmlFor="aj-url" className="text-sm font-medium">Job link</label>
              <input id="aj-url" className="input w-full" value={url} disabled={busy || needsDescription} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
            </div>
            <div>
              <label htmlFor="aj-company" className="text-sm font-medium">Company (optional)</label>
              <input id="aj-company" className="input w-full" value={company} disabled={busy || needsDescription} onChange={(e) => setCompany(e.target.value)} />
            </div>
            <div>
              <label htmlFor="aj-desc" className="text-sm font-medium">Description{needsDescription ? ' (required)' : ' (optional)'}</label>
              <textarea id="aj-desc" className="input w-full text-sm" rows={6} maxLength={50_000} value={description} disabled={busy} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
            <p className="text-xs text-muted">Only you see added jobs</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" disabled={busy} onClick={() => void submit(false)}>Add</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit(true)}>Add &amp; tailor now</button>
            </div>
            {busy && <p className="text-xs text-muted">Working... reading a job can take up to a minute.</p>}
          </div>
        ) : (
          <div key="sheet" className="space-y-3">
            <div>
              <label htmlFor="aj-sheet" className="text-sm font-medium">Sheet link</label>
              <input id="aj-sheet" className="input w-full" value={sheetUrl} disabled={busy || !!result} placeholder="Link-shared Google Sheet"
                onChange={(e) => { setSheetUrl(e.target.value); setPreview(null); }} />
            </div>
            <div>
              <label htmlFor="aj-file" className="text-sm font-medium">or a .xlsx / .csv file</label>
              <input id="aj-file" type="file" accept=".xlsx,.csv" className="block text-sm" disabled={busy || !!result}
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
            </div>
            {preview && <p className="text-sm">{preview.total} jobs ({preview.withDescription} with a description, {preview.urlOnly} link only)</p>}
            {result && <p className="text-sm font-medium">Added {result.added} / skipped {result.skipped}</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
            <p className="text-xs text-muted">Only you see added jobs</p>
            <div className="flex justify-end gap-2">
              {result ? <button type="button" className="btn btn-primary" onClick={close}>Done</button> : (
                <>
                  <button type="button" className="btn" disabled={busy || !source} onClick={() => void runPreview()}>Preview</button>
                  {preview && preview.total > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void runImport()}>Import {preview.total} jobs</button>}
                </>
              )}
            </div>
          </div>
        )}
      </Tabs>
    </Modal>
  );
}
