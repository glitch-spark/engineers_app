import { useState } from 'react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import Modal from '../Modal';

const FIELDS: { key: keyof api.SheetSettings; label: string }[] = [
  { key: 'sheetUrl', label: 'Master sheet (backup)' },
  { key: 'manualSheetUrl', label: 'Manual sheet (jobs people add)' },
];

const isSheetUrl = (u: string) => u.trim().startsWith('https://docs.google.com/');

export default function SheetSettingsModal({ sheet, serviceAccount, onClose, onSaved }: {
  sheet: api.SheetSettings; serviceAccount: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({ sheetUrl: sheet.sheetUrl ?? '', manualSheetUrl: sheet.manualSheetUrl ?? '' });
  const [saving, setSaving] = useState(false);
  const [invalid, setInvalid] = useState(false);

  async function save() {
    const next = { sheetUrl: form.sheetUrl.trim(), manualSheetUrl: form.manualSheetUrl.trim() };
    const changed = Object.fromEntries(FIELDS.filter((f) => next[f.key] !== (sheet[f.key] ?? '')).map((f) => [f.key, next[f.key]]));
    if (!Object.keys(changed).length) return onClose();
    if (Object.values(changed).some((u) => u && !isSheetUrl(u))) return setInvalid(true);
    setInvalid(false);
    setSaving(true);
    try {
      await api.saveSheetSettings(changed);
      notify.success('Sheet settings saved');
      onSaved();
    } catch (e) {
      notify.error(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Sheet settings" size="sm">
      <div className="space-y-4">
        {FIELDS.map((f) => (
          <div key={f.key} className="space-y-1">
            <label className="block text-sm font-medium">
              {f.label}
              <input className="input mt-1 w-full" aria-describedby={`${f.key}-hint`} value={form[f.key]} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
            </label>
            <p id={`${f.key}-hint`} className="text-xs text-muted">
              {serviceAccount && <>Share with <code>{serviceAccount}</code> as Editor. </>}
              {isSheetUrl(form[f.key]) && <a href={form[f.key].trim()} target="_blank" rel="noopener noreferrer" className="link">Open</a>}
            </p>
          </div>
        ))}
        {invalid && <p role="alert" className="text-sm text-red-600">Links must be Google Sheets links (https://docs.google.com/spreadsheets/…). Leave a field empty to clear it.</p>}
        <p className="text-xs text-muted">Manual sheet header: <code>Link | Company | Source | Added by | Status</code></p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>Save</button>
        </div>
      </div>
    </Modal>
  );
}
