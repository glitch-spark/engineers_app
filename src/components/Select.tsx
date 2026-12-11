import { useId } from 'react';

interface SelectOption {
  value: string;
  label: string;
  /** Not pickable: used for a group header (the native select has no optgroup here). */
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  label?: string;
  labelClassName?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  /** Accessible name when there is no visible `label` (and no external <label htmlFor>). */
  ariaLabel?: string;
  ariaDescribedBy?: string;
  /** The value failed validation: sets `aria-invalid` (pair it with `ariaDescribedBy` pointing at the error). */
  invalid?: boolean;
}

export default function Select({
  value,
  onChange,
  options,
  placeholder,
  label,
  labelClassName = 'form-label mb-1.5 block',
  className = '',
  disabled = false,
  required = false,
  name,
  id,
  ariaLabel,
  ariaDescribedBy,
  invalid = false,
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={selectId} className={labelClassName}>
          {label}
          {required && <span className="text-red-600 ml-1 dark:text-red-400" aria-hidden>*</span>}
        </label>
      )}
      <div className="select-wrapper">
        <select
          id={selectId}
          name={name}
          aria-label={label ? undefined : ariaLabel}
          aria-describedby={ariaDescribedBy}
          aria-invalid={invalid || undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`select focus-ring ${className}`}
          disabled={disabled}
          required={required}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className={option.disabled ? 'font-semibold' : undefined}
            >
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
