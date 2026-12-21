import { useState, type KeyboardEvent } from 'react';
import { cleanNote, noteLength, noteLines, toBullets } from '../lib/bullets';

/** A note's lines as a bulleted list; nothing when it has none. `label` names the list for a screen reader. */
export function BulletList({ text, label }: { text: string; label?: string }) {
  const lines = noteLines(text);
  if (!lines.length) return null;
  return (
    <ul aria-label={label} className="list-disc space-y-0.5 pl-5 text-sm text-body [overflow-wrap:anywhere]">
      {lines.map((line, i) => <li key={i}>{line}</li>)}
    </ul>
  );
}

/** A line's bullet as it is typed, with the spaces around it. */
const BULLET = /^(?:\s|•|[-*] )*/;
const lineStartOf = (text: string, at: number) => text.slice(0, at).lastIndexOf('\n') + 1;
/** Where the text of the line holding `at` starts, when `at` is before it; else `at`. */
function pastBullet(text: string, at: number) {
  const start = lineStartOf(text, at);
  const line = text.slice(start).split('\n', 1)[0];
  return Math.max(at, start + BULLET.exec(line)![0].length);
}

/**
 * Enter starts the next bullet, or splits the line at the cursor; before a line's text it adds a bullet above, and on
 * an empty bullet nothing. Shift, Ctrl, Cmd or Alt + Enter and an IME's Enter are left alone (keyCode 229: Safari,
 * which doesn't set isComposing on that keydown).
 */
function onEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
  e.preventDefault();
  const box = e.currentTarget;
  const { value, selectionStart: from, selectionEnd: end } = box;
  const lineStart = lineStartOf(value, from);
  const to = pastBullet(value, end); // the bullet a selection ends in goes with it: the new one takes its place
  if (noteLines(value.slice(lineStart, from)).length) box.setRangeText('\n• ', from, to, 'end');
  else if (from !== end) box.setRangeText('• ', lineStart, to, 'end');
  else if (noteLines(value.slice(lineStart).split('\n', 1)[0]).length) {
    box.setRangeText('• \n', lineStart, lineStart);
    box.setSelectionRange(to + 3, to + 3);
  } else return;
  // setRangeText fires no event: this one runs React's onChange, with the cursor already in place.
  box.dispatchEvent(new Event('input', { bubbles: true }));
  scrollToCursor(box);
}

/** Browsers scroll to the cursor for typed text only, not after `setRangeText`. A copy of the box measures how far down it is. */
function scrollToCursor(box: HTMLTextAreaElement) {
  const copy = box.cloneNode() as HTMLTextAreaElement;
  copy.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.style.cssText = `position:absolute;visibility:hidden;height:0;min-height:0;width:${box.offsetWidth}px`;
  copy.value = box.value.slice(0, box.selectionStart);
  box.after(copy);
  const bottom = copy.scrollHeight;
  copy.remove();
  if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
}

/**
 * Text typed before a line's bullet, or a line joined to the one above, leaves that bullet inside the text: "x• one".
 * Gives the text with it dropped, and the cursor's place; null when no bullet moved. A "•" the person typed stays.
 */
function dropMovedBullet(prev: string, next: string): { text: string; cursor: number } | null {
  let same = 0; // how much of the end is unchanged
  while (same < Math.min(prev.length, next.length) && prev.at(-1 - same) === next.at(-1 - same)) same += 1;
  const [was, at] = [prev.length - same, next.length - same];
  if (next[at] !== '•' || lineStartOf(prev, was) !== was) return null;
  const start = lineStartOf(next, at);
  const before = next.slice(start, at);
  if (!before.trim()) return null;
  const head = next.slice(0, start) + (/^\s*•/.test(before) ? before : `• ${before}`);
  return { text: head + next.slice(at).replace(/^• ?/, ''), cursor: head.length };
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
  // The box's text from before an IME composition, while one runs: rewriting the box then would break it off.
  const [composing, setComposing] = useState<string | null>(null);
  const shown = composing !== null || cleanNote(typed) === clean ? typed : toBullets(value);

  if (readOnly && composing !== null) setComposing(null); // the box went away: no compositionend will come
  if (readOnly) {
    return (
      <div role="group" aria-labelledby={`${id}-label`} className="form-group">
        <p id={`${id}-label`} className="form-label">{label}</p>
        {clean ? <BulletList text={value} /> : <p className="text-sm text-muted">Nothing written</p>}
      </div>
    );
  }

  /** Takes the box's text, compared with what it was (`prev`), with a bullet that moved into the text dropped. */
  const take = (box: HTMLTextAreaElement, prev: string) => {
    const moved = dropMovedBullet(prev, box.value);
    if (moved) {
      box.value = moved.text;
      box.setSelectionRange(moved.cursor, moved.cursor);
    }
    const next = cleanNote(box.value);
    setTyped(box.value);
    if (next !== clean) onChange(next);
  };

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
        onBlur={() => { if (composing === null) setTyped(toBullets(shown)); }}
        onKeyDown={onEnter}
        onCompositionStart={() => {
          setTyped(shown);
          setComposing(shown);
        }}
        // Some browsers send the last input event before this, some after: either way the text is taken once.
        onCompositionEnd={(e) => {
          const box = e.currentTarget;
          setComposing(null);
          // Back at the start (cancelled): only text reported while it ran is taken back.
          if (composing !== null && (box.value !== composing || cleanNote(typed) === clean)) take(box, composing);
          if (document.activeElement !== box) setTyped(toBullets(box.value)); // the tidying that blur left for now
        }}
        onChange={(e) => {
          const text = e.target.value;
          // While composing, a moved bullet waits for the end, and going back to the start is no edit of a `value` that
          // came from outside meanwhile.
          const wait = composing !== null
            && (dropMovedBullet(composing, text) || (text === composing && cleanNote(typed) !== clean));
          if (wait) setTyped(text);
          else take(e.target, composing ?? shown);
        }}
      />
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {message && <p id={`${id}-error`} role="alert" className="text-xs text-red-700 dark:text-red-400">{message}</p>}
    </div>
  );
}
