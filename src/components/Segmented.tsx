import { useId, useRef, type KeyboardEvent } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

const NEXT: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * A labelled group of mutually exclusive options that reads as one control (not loose pill buttons), styled with
 * the shared `.segmented*` classes. Keyboard: one Tab stop (the checked option, else the first); the arrow keys move
 * the selection and the focus, wrapping at the ends; Home and End go to the first and last option (WAI-ARIA radio group
 * pattern). `hideLabel` keeps the label for screen readers only (a toolbar toggle whose meaning is obvious).
 */
export default function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'md',
  disabled = false,
  hideLabel = false,
}: {
  label: string;
  /** null checks no option. */
  value: T | null;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  /** `sm` for dense toolbars and cards. */
  size?: 'sm' | 'md';
  /** Every option is dimmed and can't be chosen (e.g. while the choice is being saved). */
  disabled?: boolean;
  /** The label is not drawn; screen readers still hear it. */
  hideLabel?: boolean;
}) {
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const checked = options.findIndex((o) => o.value === value);
  const tabStop = checked === -1 ? 0 : checked;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = NEXT[e.key];
    const edge = e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : undefined;
    if (disabled || (!step && edge === undefined) || options.length === 0) return;
    e.preventDefault(); // the arrows, Home and End would scroll the page
    const next = edge ?? (index + step + options.length) % options.length;
    buttons.current[next]?.focus();
    onChange(options[next].value);
  }

  return (
    <div className="flex items-center gap-2">
      <span id={id} className={`${hideLabel ? 'sr-only' : ''} text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400`}>
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        aria-disabled={disabled || undefined}
        className={`segmented ${disabled ? 'opacity-50' : ''}`}
      >
        {options.map((o, i) => {
          const on = i === checked;
          return (
            <button
              key={o.value}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              tabIndex={i === tabStop ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`segmented-btn disabled:cursor-not-allowed ${size === 'md' ? 'px-3 text-sm' : ''} ${on ? 'segmented-btn-active' : ''}`}
            >
              {o.label}
              {o.count !== undefined && (
                <span
                  className={`rounded-md px-1.5 text-xs tabular-nums ${
                    on ? 'bg-zinc-100 text-zinc-700 dark:bg-zinc-600 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {o.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
