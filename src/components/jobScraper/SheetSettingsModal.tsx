import { useState } from 'react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import Modal from '../Modal';

const FIELDS: { key: keyof api.SheetSettings; label: string }[] = [
  { key: 'sheetUrl', label: 'Sheet link' },
  { key: 'scrapedTab', label: 'Scraped tab' },
  { key: 'manualRawTab', label: 'Manual(Raw) tab' },
  { key: 'manualTab', label: 'Manual(Filtered) tab' },
];

export default function SheetSettingsModal({ sheet, serviceAccount, onClose, onSaved }: {
  sheet: api.SheetSettings; serviceAccount: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState(sheet);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await api.saveSheetSettings(form);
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
          <label key={f.key} className="block text-sm font-medium">
            {f.label}
            <input className="input mt-1 w-full" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
          </label>
        ))}
        {serviceAccount && <p className="text-sm text-muted">Share the sheet with {serviceAccount} as Editor.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>Save</button>
        </div>
      </div>
    </Modal>
  );
}
