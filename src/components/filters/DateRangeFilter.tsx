import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import Select from '../Select';
import {
  canStep,
  customError,
  isValidDate,
  matchPreset,
  rangeFor as presetRange,
  rangeLabel,
  stepRange,
  type DatePreset,
  type DateRange,
} from '../../lib/dateRange';

/** What the URL holds for a date range: a preset, plus `from`/`to` when it is `custom` (the filter emits `''` for both otherwise). */
export interface DateRangeValue<P extends string = DatePreset> {
  preset: P;
  from?: string;
  to?: string;
}

/** Today as a local calendar date, `YYYY-MM-DD`. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The dates a value stands for, or null when it has none: `all_time`, an unknown preset, or a custom range that is
 * missing, impossible (`2026-02-31`), reversed or longer than a year. Safe to call with values read from the URL.
 */
export function resolveRange(
  value: DateRangeValue,
  today: string,
  allowFuture: boolean,
): DateRange | null {
  if (value.preset === 'custom') {
    const from = value.from ?? '';
    const to = value.to ?? '';
    return customError(from, to) === null ? { from, to } : null;
  }
  return presetRange(value.preset, today, { allowFuture }) ?? null;
}

/**
 * Preset dropdown, ‹ label › stepper and, for Custom, From / To inputs with the range's validation message.
 *
 * It is generic over the preset string so a page with its own presets (Bidders' pay weeks) can use it: give it
 * `rangeFor` to say what each preset covers, and `onStep` / `canStepForward` / `labelFor` to take over stepping and
 * the label. For `DatePreset` values it works on its own.
 *
 * It never emits a bad date, and values read from the URL may be anything: an invalid custom range shows
 * `Pick both dates.` (or the matching message) and an unknown preset shows an empty dropdown. The page should treat
 * both as "no valid range" (see `resolveRange`) and fall back to its default for an unknown preset.
 */
export default function DateRangeFilter<P extends string = DatePreset>({
  value,
  onChange,
  presets,
  allowFuture,
  today,
  labelFor,
  onStep,
  canStepForward,
  canStepBack,
  rangeFor,
  label = 'Date range',
  min,
  hint,
}: {
  value: DateRangeValue<P>;
  onChange: (value: DateRangeValue<P>) => void;
  presets: { value: P; label: string }[];
  /** Whether the range may reach past today (Interviews) or not (everything else). */
  allowFuture: boolean;
  /** `YYYY-MM-DD`; defaults to today in the browser's time zone. */
  today?: string;
  /** The text between ‹ and ›. Receives null when there are no dates (a preset `rangeFor` doesn't cover). */
  labelFor?: (range: DateRange | null) => string;
  /** Replaces the built-in stepping; the page then changes `value` itself. */
  onStep?: (dir: -1 | 1) => void;
  /** Replaces the built-in "can step forward" check. */
  canStepForward?: boolean;
  /** Replaces the built-in "can step back" check (e.g. false until the page knows where its period starts). */
  canStepBack?: boolean;
  /** Replaces the built-in date math for presets (for presets that aren't `DatePreset`s). */
  rangeFor?: (preset: P) => DateRange | null;
  /** The label above the dropdown. */
  label?: string;
  /** `YYYY-MM-DD`: the earliest day the custom pickers offer (Conversion's data start). */
  min?: string;
  /** Guidance shown behind an ⓘ next to the label (hover shows it; tap / click toggles it). */
  hint?: string;
}) {
  const [hintOpen, setHintOpen] = useState(false);
  const hintRef = useRef<HTMLDivElement>(null);
  const id = useId();

  // The hint is a small popup: Escape or a click anywhere else closes it (focus goes back to the ⓘ button on Escape).
  useEffect(() => {
    if (!hintOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!hintRef.current?.contains(e.target as Node)) setHintOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setHintOpen(false);
      hintRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [hintOpen]);
  const now = today ?? localToday();
  const preset: string = value.preset;
  const inList = presets.some((p) => p.value === preset);
  const isCustom = preset === 'custom';
  const isAllTime = preset === 'all_time';

  // The preset the user stepped from. Stepping can turn the range into Custom; it then keeps stepping by that unit.
  const [unit, setUnit] = useState<string | null>(null);
  useEffect(() => {
    if (!isCustom) setUnit(null);
  }, [isCustom]);

  const from = value.from ?? '';
  const to = value.to ?? '';
  const error = isCustom ? customError(from, to) : null;

  const rangeOf = (p: P): DateRange | null =>
    (rangeFor ? rangeFor(p) : presetRange(p as DatePreset, now, { allowFuture })) ?? null;

  let range: DateRange | null = null;
  if (isCustom) range = error === null ? { from, to } : null;
  else if (inList && !isAllTime) range = rangeOf(preset as P);

  const text = labelFor ? labelFor(range) : range ? rangeLabel(range) : isAllTime ? rangeLabel(null) : '';
  const showStepper = !isAllTime && (isCustom ? error === null : inList);
  const canGoBack = canStepBack ?? (onStep !== undefined || range !== null);
  const canGoForward = canStepForward ?? (range !== null && canStep(range, 1, now, allowFuture));

  const pick = (next: string) => {
    if (next === 'custom') {
      onChange({ preset: next as P, from: range?.from ?? '', to: range?.to ?? '' });
    } else {
      onChange({ preset: next as P, from: '', to: '' });
    }
    setUnit(null);
  };

  const step = (dir: -1 | 1) => {
    if (onStep) {
      onStep(dir);
      return;
    }
    if (!range) return;
    const by = (isCustom ? unit : preset) ?? 'custom';
    let next = stepRange(range, dir, by as DatePreset);
    if (!allowFuture && next.to > now) next = { from: next.from, to: now };

    const offered = presets.map((p) => p.value);
    let matched: string;
    if (rangeFor) {
      matched =
        offered.find((p) => {
          if (p === 'custom' || p === 'all_time') return false;
          const r = rangeFor(p);
          return r !== null && r.from === next.from && r.to === next.to;
        }) ?? 'custom';
    } else {
      matched = matchPreset(next, now, offered as string[] as DatePreset[], { allowFuture });
    }

    if (matched === 'custom') {
      setUnit(by === 'custom' ? null : by);
      onChange({ preset: 'custom' as P, from: next.from, to: next.to });
    } else {
      setUnit(null);
      onChange({ preset: matched as P, from: '', to: '' });
    }
  };

  // A bad date from the URL (2026-02-31) is never passed on: it counts as not picked.
  const validFrom = isValidDate(from) ? from : '';
  const validTo = isValidDate(to) ? to : '';
  const edit = (patch: { from?: string; to?: string }) => {
    setUnit(null);
    onChange({ preset: 'custom' as P, from: patch.from ?? validFrom, to: patch.to ?? validTo });
  };

  const dateMax = allowFuture ? undefined : now;
  const fromMax = validTo && dateMax ? (validTo < dateMax ? validTo : dateMax) : validTo || dateMax;

  return (
    <>
      {/* data-keep-escape: inside a dialog, Escape closes the open hint, not the dialog. */}
      <div className="relative w-44" ref={hintRef} data-keep-escape={hintOpen || undefined}>
        <div className="mb-1 flex items-center gap-1">
          <label htmlFor={`${id}-range`} className="form-label block">{label}</label>
          {hint && (
            <button type="button" title={hint} aria-label="About the date range" aria-expanded={hintOpen}
              aria-controls={`${id}-hint`}
              className="inline-flex rounded text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
              onClick={() => setHintOpen((o) => !o)}>
              <Info className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        {hint && hintOpen && (
          <p id={`${id}-hint`} role="note" className="absolute z-20 mt-1 w-64 rounded-md border border-zinc-200 bg-white p-2 text-xs text-body shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
            {hint}
          </p>
        )}
        <Select
          id={`${id}-range`}
          value={inList ? preset : ''}
          onChange={pick}
          options={presets}
          placeholder={inList ? undefined : 'Pick a range'}
        />
      </div>
      {showStepper && (
        <div className="flex h-[38px] items-center gap-1">
          <button
            type="button"
            className="btn-icon"
            onClick={() => step(-1)}
            disabled={!canGoBack}
            aria-label="Previous period"
            title="Previous period"
          >
            <ChevronLeft size={16} aria-hidden />
          </button>
          <span className="min-w-[9.5rem] text-center text-sm font-medium tabular-nums" aria-live="polite">
            {text}
          </span>
          <button
            type="button"
            className="btn-icon"
            onClick={() => step(1)}
            disabled={!canGoForward}
            aria-label="Next period"
            title="Next period"
          >
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
      )}
      {isCustom && (
        <>
          <div className="w-40">
            <label htmlFor={`${id}-from`} className="form-label mb-1 block">
              From
            </label>
            <input
              id={`${id}-from`}
              type="date"
              className="input text-sm"
              value={validFrom}
              min={min}
              max={fromMax}
              onChange={(e) => edit({ from: e.target.value })}
            />
          </div>
          <div className="w-40">
            <label htmlFor={`${id}-to`} className="form-label mb-1 block">
              To
            </label>
            <input
              id={`${id}-to`}
              type="date"
              className="input text-sm"
              value={validTo}
              min={validFrom || min}
              max={dateMax}
              onChange={(e) => edit({ to: e.target.value })}
            />
          </div>
          {error && (
            <p className="flex h-[38px] items-center text-xs text-red-700 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </>
  );
}
