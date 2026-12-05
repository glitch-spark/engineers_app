import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Save, Trash2 } from 'lucide-react';
import { splitTags } from '../../lib/profileRecords';

/** Warns on reload / closing the tab while there are unsaved edits (the router can't block in-app navigation;
 * the editors stay mounted across tabs, so a tab switch keeps the draft). */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

/** When the saved list changes under an untouched draft (a fresh load replacing a cached copy), follow it. */
export function useFollowSaved<T>(saved: T, dirty: boolean, reset: (s: T) => void) {
  const last = useRef(saved);
  useEffect(() => {
    const before = last.current;
    last.current = saved;
    if (before !== saved && !dirty) reset(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);
}

export function SaveBar({ dirty, saving, onSave, error }: { dirty: boolean; saving: boolean; onSave: () => void; error?: string | null }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      {error && <span className="text-xs text-red-700 dark:text-red-400" role="alert">{error}</span>}
      <span className="text-xs text-muted" aria-live="polite">{dirty ? 'Unsaved' : 'Saved'}</span>
      <button type="button" onClick={onSave} disabled={saving || !dirty || !!error} className="btn btn-sm disabled:opacity-50">
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />}
        Save
      </button>
    </div>
  );
}

/** Move up / move down / remove for one row. */
export function RowActions({ label, index, count, onMove, onRemove }: {
  label: string; index: number; count: number; onMove: (to: number) => void; onRemove: () => void;
}) {
  const cls = 'btn-outline btn-sm disabled:opacity-40';
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className={cls} aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`Move ${label} down`} disabled={index >= count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`Remove ${label}`} onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

export function TextField({ label, value, onChange, multiline, rows = 3, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; multiline?: boolean; rows?: number; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="form-label">{label}</span>
      {multiline ? (
        <textarea className="input w-full text-sm" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="input w-full text-sm" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

/** Comma-separated text for a list of tags. Keeps what is typed until blur, then shows the cleaned list. */
export function TagsField({ label, value, onChange, placeholder }: {
  label: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string;
}) {
  const joined = value.join(', ');
  const [text, setText] = useState(joined);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(joined);
  }, [joined]);
  return (
    <label className="block">
      <span className="form-label">{label}</span>
      <input
        className="input w-full text-sm"
        value={text}
        placeholder={placeholder}
        onFocus={() => { focused.current = true; }}
        onChange={(e) => {
          setText(e.target.value);
          onChange(splitTags(e.target.value));
        }}
        onBlur={() => {
          focused.current = false;
          setText(joined);
        }}
      />
    </label>
  );
}
