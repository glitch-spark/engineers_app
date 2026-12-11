import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Save, Trash2 } from 'lucide-react';
import { splitTags } from '../../lib/profileRecords';
import Button from '../Button';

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

/**
 * Keeps keyboard focus in a list when a row is removed: focus moves to the row that took its place (else the last
 * row, else the list's Add button) instead of falling back to the page (docs/ui-ux-guidelines.md §5). Mark each row
 * `data-row-of={group}` with `tabIndex={-1}`, and the list's Add button `data-add-for={group}`; call the returned
 * function with the group and the removed index.
 */
export function useFocusAfterRemove(scope: RefObject<HTMLElement>) {
  const [pending, setPending] = useState<{ group: string; index: number } | null>(null);
  useLayoutEffect(() => {
    if (!pending) return;
    setPending(null);
    const root = scope.current;
    if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>(`[data-row-of="${pending.group}"]`));
    const next = rows[Math.min(pending.index, rows.length - 1)]
      ?? root.querySelector<HTMLElement>(`[data-add-for="${pending.group}"]`);
    next?.focus();
  }, [pending, scope]);
  return (group: string, index: number) => setPending({ group, index });
}

/** A row that can take focus after a neighbour is removed: a ring, since `tabindex="-1"` hides the outline. */
export const ROW_FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400';

export function SaveBar({ dirty, saving, onSave, error }: { dirty: boolean; saving: boolean; onSave: () => void; error?: string | null }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      {error && <span className="text-xs text-red-700 dark:text-red-400" role="alert">{error}</span>}
      <span className="text-xs text-muted" role="status">{dirty ? 'Unsaved' : 'Saved'}</span>
      <Button
        size="sm"
        onClick={onSave}
        disabled={!dirty || !!error}
        busy={saving}
        busyLabel="Saving…"
        icon={<Save className="h-3.5 w-3.5" aria-hidden />}
      >
        Save
      </Button>
    </div>
  );
}

/** Move up / move down / remove for one row. */
export function RowActions({ label, index, count, onMove, onRemove }: {
  label: string; index: number; count: number; onMove: (to: number) => void; onRemove: () => void;
}) {
  const cls = 'btn-outline btn-sm';
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className={cls} aria-label={`Move ${label} up`} title="Move up" disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`Move ${label} down`} title="Move down" disabled={index >= count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`Remove ${label}`} title="Remove" onClick={onRemove}>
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
        // Grows with its text where `field-sizing` is supported (progressive enhancement), never below `rows`
        // lines; elsewhere it is a plain `rows`-high box.
        <textarea
          className="input w-full max-h-96 text-sm [field-sizing:content]"
          style={{ minBlockSize: `calc(${rows}lh + 1rem + 2px)` }}
          rows={rows}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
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
