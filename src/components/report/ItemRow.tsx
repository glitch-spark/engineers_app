import { hasTarget } from '../../api/endpoints';
import type { DayItem, ItemResultIn, LogEntry, PlanProfile } from '../../api/endpoints';
import LogEntries, { cleanEntries } from './LogEntries';

const MAX_TEXT = 500;

/** A row's result as the form holds it. `textChanged` / `choiceChanged` say the person edited them this session,
 *  so a save sends only those (a stored choice that is no longer an option would be a 422 if sent back). */
export interface RowResult {
  done: boolean;
  value: number | null;
  entries?: LogEntry[];
  text?: string | null;
  choice?: string | null;
  textChanged?: boolean;
  choiceChanged?: boolean;
}

/** What goes to the server for one row: text items always send their answer (trimmed), a choice item only what changed. */
export function resultBody(kind: DayItem['kind'], r: RowResult): ItemResultIn {
  const text = (r.text ?? '').trim();
  if (kind === 'log') return { done: r.done, entries: cleanEntries(r.entries ?? []) };
  if (kind === 'text') return { done: r.done, text };
  if (kind === 'choice') return { done: r.done, ...(r.choiceChanged ? { choice: r.choice ?? null } : {}), ...(r.textChanged ? { text } : {}) };
  return hasTarget(kind) ? { done: r.done, value: r.value } : { done: r.done };
}

/** Archived items stay on days that have a result for them (the server rebuilds results from the body). */
export const kept = (i: DayItem) => !i.archived || i.result !== null;

export default function ItemRow({
  item, result, profiles, week, disabled, valueLocked, doneLocked, note, compact, onChange,
}: {
  item: DayItem;
  result: RowResult;
  /** The person's profiles, for a log item's rows. */
  profiles?: PlanProfile[];
  /** A weekly goal's progress so far this week. */
  week?: { value: number; done: boolean; target: number | null };
  disabled: boolean;
  /** Keep the number box read-only while the checkbox stays usable. */
  valueLocked?: boolean;
  /** Keep the checkbox read-only while the number box stays usable. */
  doneLocked?: boolean;
  /** Muted trailing text, e.g. "done Mon". */
  note?: string;
  /** A number box as low as the small buttons beside it (Home). */
  compact?: boolean;
  onChange: (r: RowResult) => void;
}) {
  const target = item.result?.target ?? item.target; // a saved day keeps the target it was frozen with
  const cls = result.done ? 'line-through text-muted' : '';
  const removed = item.archived ? <span className="ml-1 text-xs text-muted">(removed)</span> : null;
  const progress = week && (
    <span className="ml-auto text-xs tabular-nums text-muted">
      {!hasTarget(item.kind) ? (note ? null : week.done ? '✓ this week' : 'Not yet this week') : <>{week.value}{week.target ? ` / ${week.target}` : ''} this week</>}
    </span>
  );
  const showTarget = !!target && !week;
  const reached = showTarget && (result.value ?? 0) >= target!;
  if (item.kind === 'text' || item.kind === 'choice') {
    const answer = result.text ?? '';
    const pick = result.choice ?? null;
    const stale = pick !== null && !item.options.includes(pick);
    const choose = (c: string | null) => onChange({ ...result, done: c !== null, choice: c, choiceChanged: true });
    return (
      <li className="rounded-lg px-1 py-1.5 hover:bg-black/5 dark:hover:bg-white/5">
        <label className="flex items-center gap-2 text-sm text-body">
          {/* done follows the answer; the box only mirrors it */}
          <input type="checkbox" className="h-4 w-4" disabled checked={result.done} readOnly />
          <span className={`min-w-0 break-words ${cls}`}>{item.text}</span>{removed}
          {progress}
          {note && <span className="ml-auto text-xs text-muted">{note}</span>}
        </label>
        {disabled ? (
          <p className="ml-6 whitespace-pre-wrap break-words text-sm text-body">
            {item.kind === 'text' ? answer : [pick, answer].filter(Boolean).join(' — ')}
            {!(item.kind === 'text' ? answer : pick || answer) && <span className="text-muted">No answer</span>}
          </p>
        ) : item.kind === 'text' ? (
          <div className="ml-6 mt-1">
            <textarea
              aria-label={`${item.text} answer`}
              className="input min-h-[3.5rem] max-h-60 w-full [field-sizing:content]"
              maxLength={MAX_TEXT}
              value={answer}
              onChange={(e) => onChange({ ...result, done: e.target.value.trim() !== '', text: e.target.value, textChanged: true })}
            />
            <span className="block text-right text-xs tabular-nums text-muted">{answer.length} / {MAX_TEXT}</span>
          </div>
        ) : (
          <div className="ml-6 mt-1 space-y-1.5">
            <div role="group" aria-label={item.text} className="flex flex-wrap gap-1.5">
              {stale && (
                <button type="button" disabled aria-pressed className="btn-outline btn-sm ring-1 ring-sky-600 dark:ring-sky-400">
                  {pick} (no longer an option)
                </button>
              )}
              {item.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={pick === o}
                  className={`btn-sm ${pick === o ? 'btn' : 'btn-outline'}`}
                  onClick={() => choose(pick === o ? null : o)}
                >
                  {o}
                </button>
              ))}
            </div>
            <input
              type="text"
              aria-label={`${item.text} note`}
              className="input w-full"
              maxLength={MAX_TEXT}
              placeholder="Add a note (optional)"
              value={answer}
              onChange={(e) => onChange({ ...result, text: e.target.value, textChanged: true })}
            />
          </div>
        )}
      </li>
    );
  }
  if (item.kind === 'log') {
    const entries = result.entries ?? [];
    return (
      <li className="rounded-lg px-1 py-1.5 hover:bg-black/5 dark:hover:bg-white/5">
        <label className="flex items-center gap-2 text-sm text-body">
          {/* done follows the entries; the box only mirrors it */}
          <input type="checkbox" className="h-4 w-4" disabled checked={result.done} readOnly />
          <span className={`min-w-0 break-words ${cls}`}>{item.text}</span>{removed}
          {progress}
          {note && <span className="ml-auto text-xs text-muted">{note}</span>}
        </label>
        <LogEntries
          entries={entries}
          profiles={profiles ?? []}
          disabled={disabled}
          onChange={(next) => onChange({ done: next.some((e) => e.note.trim() !== ''), value: null, entries: next })}
        />
      </li>
    );
  }
  if (!hasTarget(item.kind)) {
    return (
      <li className="rounded-lg px-1 py-1.5 hover:bg-black/5 dark:hover:bg-white/5">
        <label className="flex items-center gap-2 text-sm text-body">
          <input
            type="checkbox"
            className="h-4 w-4"
            disabled={disabled || doneLocked}
            checked={result.done}
            onChange={(e) => onChange({ done: e.target.checked, value: null })}
          />
          <span className={`min-w-0 break-words ${cls}`}>{item.text}</span>{removed}
          {progress}
          {note && <span className="ml-auto text-xs text-muted">{note}</span>}
        </label>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm text-body hover:bg-black/5 dark:hover:bg-white/5">
      <input
        type="checkbox"
        className="h-4 w-4"
        aria-label={`${item.text} done`}
        disabled={disabled || doneLocked}
        checked={result.done}
        onChange={(e) => onChange({ done: e.target.checked, value: result.value })}
      />
      <span className={`min-w-0 break-words ${cls}`}>{item.text}{removed}</span>
      {/* the number and its target share one box, next to the text they belong to (user, 2026-11-20) */}
      <span
        data-count-box
        className="inline-flex shrink-0 items-center rounded-lg border border-zinc-300 bg-white pr-2 focus-within:border-sky-600 focus-within:ring-2 focus-within:ring-sky-600 dark:border-zinc-700 dark:bg-zinc-900 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400"
      >
        <input
          aria-label={item.text}
          type="number"
          min={0}
          step={item.kind === 'hours' ? 'any' : 1}
          placeholder="0"
          className={`w-12 bg-transparent pl-2 text-right tabular-nums outline-none disabled:opacity-60 ${compact ? 'py-0.5' : 'py-1'}`}
          disabled={disabled || valueLocked}
          value={result.value ?? ''}
          onChange={(e) => {
            const value = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
            const reaches = value !== null && (target ? value >= target : value > 0);
            onChange({ done: result.done || reaches, value });
          }}
        />
        {showTarget ? <span className="ml-1 text-xs tabular-nums text-muted">/ {target}</span> : null}
      </span>
      {showTarget && (
        <span aria-hidden className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded bg-zinc-100 sm:block dark:bg-zinc-800">
          <span
            data-count-bar
            className={`block h-full rounded ${reached ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-sky-600 dark:bg-sky-400'}`}
            style={{ width: `${Math.min(100, Math.round(((result.value ?? 0) / target!) * 100))}%` }}
          />
        </span>
      )}
      <span className="flex-1" />
      {progress}
      {note && <span className="text-xs text-muted">{note}</span>}
    </li>
  );
}
