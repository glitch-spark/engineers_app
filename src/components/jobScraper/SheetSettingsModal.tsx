import { useState } from 'react';
import { Info } from 'lucide-react';
import * as api from '../../api/endpoints';
import { messageOf, notify } from '../../lib/notify';
import Button from '../Button';
import Modal from '../Modal';

const FIELDS: { key: keyof api.SheetSettings; label: string }[] = [
  { key: 'sheetUrl', label: 'Master sheet (backup)' },
  { key: 'manualSheetUrl', label: 'Manual sheet' },
];

const isSheetUrl = (u: string) => u.trim().startsWith('https://docs.google.com/');

export default function SheetSettingsModal({ sheet, serviceAccount, onClose, onSaved }: {
  sheet: api.SheetSettings; serviceAccount: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({ sheetUrl: sheet.sheetUrl ?? '', manualSheetUrl: sheet.manualSheetUrl ?? '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (saving) return;
    const next = { sheetUrl: form.sheetUrl.trim(), manualSheetUrl: form.manualSheetUrl.trim() };
    const changed = Object.fromEntries(FIELDS.filter((f) => next[f.key] !== (sheet[f.key] ?? '')).map((f) => [f.key, next[f.key]]));
    if (!Object.keys(changed).length) return onClose();
    if (Object.values(changed).some((u) => u && !isSheetUrl(u))) {
      return setError('Links must be Google Sheets links (https://docs.google.com/spreadsheets/…). Leave a field empty to clear it.');
    }
    setError('');
    setSaving(true);
    try {
      await api.saveSheetSettings(changed);
      notify.success('Sheet settings saved');
      onSaved();
    } catch (e) {
      // The usual cause is a sheet that isn't shared with the scraper's account yet, so say who to share it with.
      setError(`${messageOf(e, 'Could not save the sheet settings')}${serviceAccount ? ` Check the sheet is shared with ${serviceAccount} as Editor.` : ''}`);
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(serviceAccount!);
      notify.success('Copied');
    } catch {
      notify.error(new Error("Couldn't copy. Select the address and copy it by hand."));
    }
  }

  return (
    <Modal open onClose={onClose} title="Sheet settings" size="sm" busy={saving}>
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {FIELDS.map((f) => (
          <div key={f.key} className="space-y-1.5">
            <label htmlFor={`sheet-${f.key}`} className="form-label block">{f.label}</label>
            <div className="flex items-center gap-2">
              <input id={`sheet-${f.key}`} type="url" inputMode="url" autoComplete="off" spellCheck={false} className="input w-full" value={form[f.key]}
                placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              {isSheetUrl(form[f.key]) && (
                <a href={form[f.key].trim()} target="_blank" rel="noopener noreferrer" aria-label={`Open ${f.label}`} className="btn-outline btn-sm shrink-0">Open ↗</a>
              )}
            </div>
          </div>
        ))}
        {serviceAccount && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted"><Info className="mr-1 inline h-4 w-4 align-[-3px]" aria-hidden />Sharing help</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span>Share each sheet with <code className="break-all">{serviceAccount}</code> as Editor.</span>
              <Button variant="outline" size="sm" onClick={() => void copy()}>Copy</Button>
            </div>
          </details>
        )}
        {error && <p role="alert" className="break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" busy={saving} busyLabel="Saving…">Save</Button>
        </div>
      </form>
    </Modal>
  );
}
