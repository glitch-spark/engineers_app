import { useId } from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  /** The label is not drawn (a table cell under its column header); screen readers still hear it. */
  hideLabel?: boolean;
}

/**
 * An on/off toggle built on a real checkbox (form semantics, Space to toggle, label click). `switch` is the native
 * switch attribute (Modern Web Guidance `switch`): browsers that support it treat the box as a switch; the others
 * ignore it, and `role="switch"` keeps the semantics everywhere. The track and thumb are drawn here, so it looks the
 * same in every browser.
 */
export default function Switch({ checked, onChange, label, description, disabled = false, id, hideLabel = false }: SwitchProps) {
  const autoId = useId();
  const switchId = id ?? `switch-${autoId}`;
  const descId = description ? `${switchId}-desc` : undefined;

  return (
    <div className={`flex items-start ${hideLabel ? '' : 'justify-between gap-3'}`}>
      <div className="min-w-0">
        <label htmlFor={switchId} className={`${hideLabel ? 'sr-only' : 'block'} text-sm font-medium cursor-pointer`}>
          {label}
        </label>
        {description && (
          <p id={descId} className="text-xs text-muted text-pretty">
            {description}
          </p>
        )}
      </div>
      <span className={`relative inline-flex shrink-0 ${disabled ? 'opacity-60' : ''}`}>
        <input
          id={switchId}
          type="checkbox"
          role="switch"
          {...({ switch: '' } as Record<string, string>)}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={descId}
          disabled={disabled}
          className={`h-6 w-11 cursor-pointer appearance-none rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 dark:focus-visible:ring-sky-400 dark:focus-visible:ring-offset-zinc-950 disabled:cursor-not-allowed ${
            checked
              ? 'bg-sky-700 border-sky-700'
              : 'bg-zinc-200 border-zinc-500 dark:bg-zinc-800 dark:border-zinc-500'
          }`}
        />
        <span
          aria-hidden
          className={`pointer-events-none absolute left-px top-0.5 size-5 rounded-full bg-white shadow-sm motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </div>
  );
}
