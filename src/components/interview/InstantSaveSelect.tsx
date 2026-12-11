import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type RefObject } from 'react';
import Spinner from '../Spinner';

export type InstantSaveOption = { value: string; label: string; disabled?: boolean };

/** Keys that never change a closed select's value, or that open its list (the pick in the list is a real choice). */
const PASSIVE_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape', 'Enter', ' ', 'F4']);

/** Focus fell out of the page (the control was disabled while it saved): nothing useful has it. */
function focusIsLost(): boolean {
  const active = typeof document === 'undefined' ? null : document.activeElement;
  return !active || active === document.body || active.id === 'main';
}

/**
 * A `<select>` that saves its value on its own (round status, caller): a pick with the mouse or touch saves at once,
 * but a value reached with the keyboard is only a draft until Enter or leaving the select, so moving through the options
 * with the arrow keys (each step fires `change` on a closed select in Chrome and Edge on Windows) never saves the
 * options passed on the way (WCAG 3.2.2). Escape puts the saved value back. While the save runs the select shows the
 * new value, disabled and busy, with a spinner beside it; a failed save puts the saved value back.
 */
export default function InstantSaveSelect({
  value,
  options,
  onSave,
  label,
  id,
  className = '',
  classNameFor,
  width = 'w-auto',
  wrapperClassName = '',
  disabled = false,
  describedBy,
  revertOnBlurTo,
}: {
  /** The saved value. */
  value: string;
  options: InstantSaveOption[];
  /** Saves a value. Resolve `false` when nothing was saved (the user backed out of a follow-up question); a rejected
   *  promise means it failed (the caller reports it). Either way the select goes back to the saved value. */
  onSave: (next: string) => Promise<unknown>;
  /** Accessible name. */
  label: string;
  id?: string;
  /** Extra classes on the select (a size). */
  className?: string;
  /** Classes for the value shown (a status tint follows the pick, not only the saved value). */
  classNameFor?: (shown: string) => string;
  /** Width class of the select (default: as wide as its longest option). */
  width?: string;
  wrapperClassName?: string;
  disabled?: boolean;
  describedBy?: string;
  /** Moving focus to this control (a Cancel button next to the select) drops the keyboard draft instead of saving it. */
  revertOnBlurTo?: RefObject<HTMLElement>;
}) {
  // The value shown instead of the saved one: a keyboard draft, the value being saved, or a saved value the parent
  // hasn't caught up with yet.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  const saved = useRef(value);
  const latestValue = useRef(value);
  latestValue.current = value;
  const busy = useRef(false);
  // The last interaction was a key press: the next `change` is keyboard browsing, not a pick.
  const keyed = useRef(false);
  const refocus = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The saved value changed (the save landed, or someone else changed it): show it.
  useEffect(() => {
    saved.current = value;
    if (!busy.current) setDraft(null);
  }, [value]);

  // Disabling the focused select while it saved can drop focus to the page: give it back.
  useEffect(() => {
    if (saving || !refocus.current) return;
    refocus.current = false;
    if (focusIsLost()) selectRef.current?.focus();
  }, [saving]);

  const show = (next: string) => setDraft(next === latestValue.current ? null : next);
  const revert = () => {
    keyed.current = false;
    show(saved.current);
  };

  const commit = async (next: string) => {
    if (busy.current) return;
    keyed.current = false;
    if (next === saved.current) {
      show(next);
      return;
    }
    busy.current = true;
    refocus.current = document.activeElement === selectRef.current;
    setDraft(next);
    setSaving(true);
    let ok = false;
    try {
      ok = (await onSave(next)) !== false;
    } catch {
      ok = false; // the caller reported it
    }
    busy.current = false;
    if (!mounted.current) return;
    if (ok) saved.current = next;
    setSaving(false);
    show(saved.current);
  };

  const shown = draft ?? value;
  const pendingDraft = draft !== null && draft !== saved.current && !saving;

  const onChange = (e: ChangeEvent<HTMLSelectElement>) => {
    if (busy.current) return;
    const next = e.target.value;
    if (keyed.current) setDraft(next);
    else void commit(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLSelectElement>) => {
    if (e.key === 'Enter') {
      if (!e.nativeEvent.isComposing && pendingDraft && draft !== null) {
        e.preventDefault();
        void commit(draft);
      }
      return;
    }
    if (e.key === 'Escape') {
      if (pendingDraft) {
        // `data-keep-escape` keeps a dialog behind it open; this Escape only undoes the draft.
        e.stopPropagation();
        revert();
      }
      return;
    }
    if (e.key.startsWith('Arrow') && e.altKey) return; // Alt+Arrow opens the list
    if (!PASSIVE_KEYS.has(e.key)) keyed.current = true;
  };

  const onBlur = (e: FocusEvent<HTMLSelectElement>) => {
    if (busy.current) return;
    if (!pendingDraft || draft === null) {
      keyed.current = false;
      return;
    }
    if (revertOnBlurTo?.current && e.relatedTarget === revertOnBlurTo.current) revert();
    else void commit(draft);
  };

  return (
    <span className={`inline-flex items-center gap-1.5 ${wrapperClassName}`}>
      <span className="select-wrapper w-auto">
        <select
          ref={selectRef}
          id={id}
          aria-label={label}
          aria-describedby={describedBy}
          aria-busy={saving || undefined}
          data-keep-escape={pendingDraft ? '' : undefined}
          className={`select focus-ring pr-8 ${width} ${className} ${classNameFor?.(shown) ?? ''}`}
          value={shown}
          disabled={disabled || saving}
          onMouseDown={() => {
            keyed.current = false;
          }}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
      {/* A fixed slot, so the spinner appearing doesn't push the row around. */}
      <span className="inline-flex w-3 shrink-0 justify-center" aria-hidden={saving || undefined}>
        {saving && <Spinner size="xs" className="text-sky-600 dark:text-sky-400" />}
        {/* A keyboard pick is only a draft: show that it is not saved yet (Enter or leaving the field saves it). */}
        {pendingDraft && <span aria-hidden className="h-2 w-2 rounded-full bg-amber-500" />}
      </span>
      {/* Always mounted so screen readers announce the text change; visible only while a draft is pending. */}
      <span role="status" className={pendingDraft ? 'text-xs text-amber-700 dark:text-amber-400' : 'sr-only'}>
        {pendingDraft ? 'Enter to save' : ''}
      </span>
    </span>
  );
}
