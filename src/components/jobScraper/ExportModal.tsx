import { useEffect, useState } from 'react';
import * as api from '../../api/endpoints';
import { jobScraperExportBody, type JobScraperFilters } from '../../lib/jobScraperFilters';
import { messageOf, notify } from '../../lib/notify';
import Modal from '../Modal';

export default function ExportModal({ filters, sheet, onClose, onExported }: {
  filters: JobScraperFilters; sheet: api.SheetSettings; onClose: () => void; onExported: () => void;
}) {
  const [target, setTarget] = useState<'scraped' | 'manual'>('scraped');
  const [preview, setPreview] = useState<api.ExportResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setPreview(null);
    setError('');
    api.exportScrapedJobs(jobScraperExportBody(filters, target, true))
      .then((r) => { if (live) setPreview(r); })
      .catch((e) => { if (live) setError(messageOf(e, 'Could not count jobs')); });
    return () => { live = false; };
  }, [filters, target]);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      const r = await api.exportScrapedJobs(jobScraperExportBody(filters, target));
      notify.success(`Added ${r.added} rows to ${r.tab}` + (r.alreadyInSheet ? ` (${r.alreadyInSheet} already in the sheet)` : ''));
      onExported();
    } catch (e) {
      setError(messageOf(e, 'Export failed'));
    } finally {
      setBusy(false);
    }
  }

  const total = preview ? preview.count + preview.remaining : 0;
  const label = !preview ? 'Export' : preview.remaining > 0 ? `Export ${preview.count} of ${total}` : `Export ${preview.count}`;
  const options = [
    { value: 'scraped' as const, label: 'Scraped (Engineer)', tab: sheet.scrapedTab },
    { value: 'manual' as const, label: 'Manual(Filtered)', tab: sheet.manualTab },
  ];

  return (
    <Modal open onClose={onClose} title="Export to Google Sheet" size="sm">
      <div className="space-y-4">
        <fieldset className="space-y-2">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="radio" name="export-target" checked={target === o.value} onChange={() => setTarget(o.value)} />
              {o.label} <span className="text-muted">→ {o.tab}</span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || !preview || preview.count === 0} onClick={confirm}>{label}</button>
        </div>
      </div>
    </Modal>
  );
}
