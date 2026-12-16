import { INTERVIEW_STAGE_ORDER, TECH_SUB_STAGE_VALUES, stageLabel } from '../../lib/stageBadge';

const TECHNICAL = new Set<string>(TECH_SUB_STAGE_VALUES);

/** One stage dropdown; tech rounds are grouped under "Technical" (no sub-stage step). */
export default function StagePicker({
  id,
  value,
  onChange,
  disabled,
  describedBy,
  required = false,
  invalid = false,
}: {
  id: string;
  value: string;
  onChange: (stage: string) => void;
  disabled?: boolean;
  describedBy?: string;
  /** Told to assistive tech (the label shows a "*"). */
  required?: boolean;
  invalid?: boolean;
}) {
  const order = INTERVIEW_STAGE_ORDER as readonly string[];
  const before = order.filter((s) => !TECHNICAL.has(s) && order.indexOf(s) < order.indexOf('tech_round_1'));
  const technical = order.filter((s) => TECHNICAL.has(s));
  const after = order.filter((s) => !TECHNICAL.has(s) && !before.includes(s));
  return (
    <div className="select-wrapper">
      <select
        id={id}
        className="select focus-ring w-full pr-8"
        value={value}
        disabled={disabled}
        aria-required={required || undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select stage…</option>
        {before.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
        <optgroup label="Technical">
          {technical.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
        </optgroup>
        {after.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
      </select>
    </div>
  );
}
