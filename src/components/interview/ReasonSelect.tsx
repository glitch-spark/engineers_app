import Select from '../Select';
import { FieldError, describedBy } from './FieldError';
import { JUST_FIXING_TIME, RESCHEDULE_QUESTION, RESCHEDULE_REASONS, STATUS_NOTE_MAX, type ReasonOption } from '../../lib/stageBadge';

/** A required pick from a fixed reason list, with the picked option's helper text under it. */
export default function ReasonSelect({
  id,
  label,
  options,
  value,
  onChange,
  disabled,
  error,
}: {
  id: string;
  label: string;
  options: ReasonOption[];
  /** '' = nothing picked yet (also how a round from before reasons existed opens). */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** Validation message after a submit attempt. */
  error?: string;
}) {
  const help = options.find((o) => o.value === value)?.help;
  return (
    <div>
      <Select
        id={id}
        label={label}
        labelClassName="form-label mb-1 block"
        required
        placeholder="Pick a reason"
        options={options}
        value={value}
        onChange={onChange}
        disabled={disabled}
        invalid={!!error}
        ariaDescribedBy={describedBy(error && `${id}-error`, help && `${id}-help`)}
      />
      <FieldError id={`${id}-error`} message={error} />
      {help && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}

/** "Why was it rescheduled?" with optional details; "Just fixing the time" takes no details. */
export function RescheduleQuestion({
  id,
  reason,
  note,
  onChange,
  disabled,
  error,
}: {
  id: string;
  reason: string;
  note: string;
  onChange: (patch: { rescheduleReason?: string; rescheduleNote?: string }) => void;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <div className="space-y-3">
      <ReasonSelect id={id} label={RESCHEDULE_QUESTION} options={RESCHEDULE_REASONS} value={reason} disabled={disabled}
        error={error} onChange={(v) => onChange({ rescheduleReason: v })} />
      {reason && reason !== JUST_FIXING_TIME && (
        <div>
          <label htmlFor={`${id}-note`} className="form-label mb-1 block">Details (optional)</label>
          <input id={`${id}-note`} className="input" value={note} disabled={disabled} maxLength={STATUS_NOTE_MAX}
            onChange={(e) => onChange({ rescheduleNote: e.target.value })} />
        </div>
      )}
    </div>
  );
}
