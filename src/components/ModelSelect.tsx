import { useId } from 'react';
import Select from './Select';
import Segmented from './Segmented';
import { formatUsd } from '../lib/modelCost';
import type { ModelChoice } from '../lib/useModelChoice';
import type { ModelOption } from '../api/endpoints';

function optionLabel(o: ModelOption): string {
  const cost = o.estCostUsd == null ? 'cost n/a' : `~${formatUsd(o.estCostUsd)}/run`;
  return [o.label, o.tag, cost].filter(Boolean).join(' · ');
}

interface ModelSelectProps {
  label: string;
  choice: ModelChoice;
  disabled?: boolean;
  labelClassName?: string;
}

/**
 * Two-step model picker: choose a provider, then one of its suggested models for the task.
 * Renders nothing when no model can be offered (the server then picks its default).
 */
export default function ModelSelect({
  label,
  choice,
  disabled = false,
  labelClassName = 'form-label mb-1 block',
}: ModelSelectProps) {
  const hintId = useId();
  const { providers, provider, setProvider, options, value, setValue, loading } = choice;
  if (!loading && options.length === 0) return null;
  const selected = options.find((o) => o.id === value);
  return (
    <div>
      {providers.length > 1 && (
        // The shared segmented control (one Tab stop, arrow keys). It has no disabled state of its own, so the
        // fieldset disables its buttons natively while the picker is disabled; the control labels its own group.
        <fieldset disabled={disabled} className="mb-2 min-w-0 border-0 p-0 disabled:opacity-50">
          <Segmented
            size="sm"
            label={`${label} provider`}
            value={provider || null}
            options={providers.map((p) => ({ value: p.id, label: p.label }))}
            onChange={setProvider}
          />
        </fieldset>
      )}
      <Select
        label={label}
        labelClassName={labelClassName}
        value={value}
        onChange={setValue}
        options={options.map((o) => ({ value: o.id, label: optionLabel(o) }))}
        placeholder={loading ? 'Loading models…' : undefined}
        disabled={disabled || loading}
        ariaDescribedBy={selected ? hintId : undefined}
      />
      {selected && (
        <p id={hintId} className="mt-1 text-xs text-faint">
          {selected.bestFor}
        </p>
      )}
    </div>
  );
}
