import { useEffect, useId, useRef, useState } from 'react';
import { useSWRConfig, type Key } from 'swr';
import * as api from '../../api/endpoints';
import { BulletList } from '../BulletField';
import { InlineError } from '../states';

/** How long after the last keystroke the note is saved. */
const AUTOSAVE_MS = 1200;

type Status = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';
const STATUS: Record<Status, string> = {
  idle: 'One goal per line · your team sees these', unsaved: 'Unsaved', saving: 'Saving…', saved: 'Saved · your team sees these', error: 'Not saved',
};

/**
 * The week's "My goals this week": an own note autosaves (1.2 s after typing stops, and on blur), never with two saves
 * in flight; someone else's shows read-only, or nothing when empty. `text` is read once: key the note on the week and
 * the person. `onDirtyChange(dirty, failed)` reports text not saved yet, and whether its last save failed, for the page's leave guards.
 */
export default function WeekNote({ week, weekKey, text, readOnly = false, onDirtyChange }: {
  week: string;
  /** The SWR key of the week's read, updated with each save's answer. */
  weekKey: Key;
  text: string;
  readOnly?: boolean;
  onDirtyChange?: (dirty: boolean, failed?: boolean) => void;
}) {
  const { mutate } = useSWRConfig();
  const id = useId();
  const [value, setValue] = useState(text);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(text); // what is in the box
  const saved = useRef(text); // what the server has
  const busy = useRef(false);
  const failed = useRef(false); // the last save failed: kept until a save succeeds, not cleared by typing
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const alive = useRef(true);
  const report = useRef(onDirtyChange);
  report.current = onDirtyChange;

  const saveNow = useRef<() => Promise<void>>();

  // Set again on mount: StrictMode mounts, cleans up and mounts once more. Leaving with text not saved (no blur: the card
  // goes away) saves it now, through the last render's `save`, so it goes to the week and person this note was shown for.
  useEffect(() => {
    alive.current = true;
    return () => {
      clearTimeout(timer.current);
      if (latest.current !== saved.current) void saveNow.current?.();
      alive.current = false;
      report.current?.(false);
    };
  }, []);

  const save = async () => {
    clearTimeout(timer.current);
    if (busy.current || latest.current === saved.current) return;
    busy.current = true;
    const sent = latest.current;
    setStatus('saving');
    setError(null);
    try {
      const plan = await api.putWeekNote(week, sent);
      saved.current = sent;
      failed.current = false;
      void mutate(weekKey, plan, { revalidate: false });
      void mutate(['team-report', week]);
      if (alive.current && latest.current === sent) { setStatus('saved'); report.current?.(false, false); }
    } catch (e) {
      failed.current = true;
      if (alive.current) { setStatus('error'); setError(e); report.current?.(true, true); }
    } finally {
      busy.current = false;
    }
    // Typed while saving: the latest text goes next.
    // A failed save is not retried on its own: only Retry (or the next keystroke) tries again.
    if (!failed.current && latest.current !== saved.current) void save();
  };

  saveNow.current = save;

  if (readOnly) {
    if (!text.trim()) return null;
    return (
      <div>
        <p className="mb-1.5 text-sm font-semibold text-strong">Goals this week</p>
        <BulletList text={text} label="Goals this week" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-strong">My goals this week</label>
        <span className="text-xs text-muted" aria-live="polite">{status === 'error' ? '' : STATUS[status]}</span>
      </div>
      <textarea
        id={id}
        rows={1}
        maxLength={4000}
        value={value}
        placeholder="One per line, like: finish the Globex take-home, learn GraphQL basics"
        onChange={(e) => {
          latest.current = e.target.value;
          setValue(e.target.value);
          setStatus(busy.current ? 'saving' : 'unsaved');
          report.current?.(true, failed.current);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
        }}
        onBlur={() => void save()}
        // Grows with its text where `field-sizing` exists; elsewhere it stays a few lines tall.
        className="input block min-h-10 w-full resize-none [field-sizing:content] [@supports(not_(field-sizing:content))]:min-h-20"
      />
      {status === 'error' && (
        <InlineError title="Couldn't save your goals" error={error} onRetry={() => void save()} className="mt-2" />
      )}
    </div>
  );
}
