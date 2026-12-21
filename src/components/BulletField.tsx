import { useState, type KeyboardEvent } from 'react';
import { cleanNote, noteLength, noteLines, toBullets } from '../lib/bullets';

/** A note's lines as a bulleted list; nothing when it has none. */
export function BulletList({ text }: { text: string }) {
  const lines = noteLines(text);
  if (!lines.length) return null;
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-sm text-body [overflow-wrap:anywhere]">
      {lines.map((line, i) => <li key={i}>{line}</li>)}
    </ul>
  );
}

/**
 * Enter starts the next bullet, or splits the line at the cursor; before a line's text (an empty bullet) it adds
 * nothing. Shift, Ctrl, Cmd or Alt + Enter and an IME's Enter are left alone (keyCode 229: Safari, which doesn't set
 * isComposing on that keydown).
 */
function onEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
  e.preventDefault();
  const box = e.currentTarget;
  const { value, selectionStart: from, selectionEnd: to } = box;
  const lineStart = value.slice(0, from).lastIndexOf('\n') + 1;
  if (noteLines(value.slice(lineStart, from)).length) box.setRangeText('\n• ', from, to, 'end');
  else if (from !== to) box.setRangeText('• ', lineStart, to, 'end');
  else return;
  // setRangeText fires no event: this one runs React's onChange, with the cursor already in place.
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * A note typed as bullets. `value` and `onChange` are the clean text (one plain line per bullet), and `maxLength` counts
 * that text: typing over it is kept and flagged, so check `noteLength` before saving.
 */
export default function BulletField({ id, label, value, onChange, maxLength, hint, error, required = false, readOnly = false }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  hint?: string;
  error?: string;
  required?: boolean;
  readOnly?: boolean;
}) {
  // What is in the box, half-typed bullets included. It stands while it means the same as `value`, so the parent
  // rendering again never moves the cursor; a different `value` from outside is shown instead.
  const [typed, setTyped] = useState(() => toBullets(value));
  const clean = cleanNote(value);
  const shown = cleanNote(typed) === clean ? typed : toBullets(value);

  if (readOnly) {
    return (
      <div role="group" aria-labelledby={`${id}-label`} className="form-group">
        <p id={`${id}-label`} className="form-label">{label}</p>
        {clean ? <BulletList text={value} /> : <p className="text-sm text-muted">Nothing written</p>}
      </div>
    );
  }

  const count = noteLength(value);
  const max = maxLength.toLocaleString('en-US');
  const message = count > maxLength ? `Too long. Keep it to ${max} characters.` : error;
  const describedBy = [message && `${id}-error`, hint && `${id}-hint`, `${id}-count`].filter(Boolean).join(' ');
  return (
    <div className="form-group">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="form-label">
          {label}
          {required && <span className="ml-1 text-red-600 dark:text-red-400" aria-hidden>*</span>}
        </label>
        <span id={`${id}-count`} className={`text-xs tabular-nums ${count > maxLength ? 'text-red-700 dark:text-red-400' : 'text-muted'}`}>
          <span>{count.toLocaleString('en-US')}/{max}</span><span className="sr-only"> characters used</span>
        </span>
      </div>
      <textarea
        id={id}
        className={`input min-h-20 max-h-72 [field-sizing:content] ${message ? 'border-red-500 dark:border-red-400' : ''}`}
        value={shown}
        required={required}
        aria-invalid={!!message}
        aria-describedby={describedBy}
        onFocus={() => { if (!shown) setTyped('• '); }}
        onBlur={() => setTyped(toBullets(shown))}
        onKeyDown={onEnter}
        onChange={(e) => {
          const next = cleanNote(e.target.value);
          setTyped(e.target.value);
          if (next !== clean) onChange(next);
        }}
      />
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {message && <p id={`${id}-error`} role="alert" className="text-xs text-red-700 dark:text-red-400">{message}</p>}
    </div>
  );
}
