import Select from '../Select';
import { INTERVIEW_STATUSES, STATUS_NOTE_MAX, statusNotePrompt, statusReasonPrompt } from '../../lib/stageBadge';
import { DURATION_OPTIONS, type RoundFormState } from '../../lib/interviewForm';
import StagePicker from './StagePicker';
import CallerFields from './CallerFields';
import RoundDetailsFields from './RoundDetailsFields';
import ReasonSelect, { RescheduleQuestion } from './ReasonSelect';
import { fromZoned, zoneAbbrev } from '../../lib/interviewTimezone';
import { FieldError } from './FieldError';

function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Stage, when, outcome and per-round details for one round. */
export default function RoundFields({
  round,
  onChange,
  disabled,
  idPrefix,
  tz,
  legend = 'Round',
  callerEditable = true,
  ownerId,
  reschedule = false,
  details = false,
  errors,
}: {
  round: RoundFormState;
  onChange: (patch: Partial<RoundFormState>) => void;
  disabled?: boolean;
  idPrefix: string;
  /** Zone the date and time are entered in. */
  tz: string;
  legend?: string;
  /** Whether this user may pick the caller (see CallerFields). */
  callerEditable?: boolean;
  /** The interview's owner, never offered as the caller. */
  ownerId?: string;
  /** The saved start of a scheduled round was changed: ask why it was rescheduled. */
  reschedule?: boolean;
  /** Existing round, owner or admin: edit interviewers, type and meeting link (they replace the single name). */
  details?: boolean;
  /** Validation messages after a submit attempt, keyed `round-<field>` (the field's id without the prefix). */
  errors?: Record<string, string>;
}) {
  const id = (k: string) => `${idPrefix}-round-${k}`;
  const err = (k: string) => errors?.[`round-${k}`];
  const errId = (k: string) => (err(k) ? `${id(k)}-error` : undefined);
  const invalid = (k: string) => !!err(k) || undefined;
  const req = <span className="text-red-700 dark:text-red-400" aria-hidden> *</span>;
  const durations = DURATION_OPTIONS.includes(round.durationMin)
    ? DURATION_OPTIONS
    : [...DURATION_OPTIONS, round.durationMin].toSorted((a, b) => a - b);
  // Abbreviation for the round's own date (EST vs EDT), in the chosen zone.
  const tzLabel = zoneAbbrev(round.date ? fromZoned(round.date, round.time || '12:00', tz) : new Date(), tz);
  const noteCopy = statusNotePrompt(round.status);
  const why = statusReasonPrompt(round.status);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{legend}</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={id('stage')} className="form-label mb-1 block">Stage{req}</label>
          <StagePicker id={id('stage')} value={round.stage} onChange={(v) => onChange({ stage: v })} disabled={disabled} required
            invalid={!!err('stage')} describedBy={errId('stage')} />
          <FieldError id={`${id('stage')}-error`} message={err('stage')} />
        </div>
        <div>
          <label htmlFor={id('status')} className="form-label mb-1 block">Status</label>
          <Select
            id={id('status')}
            value={round.status}
            // Each status has its own reason list (or none): a picked reason never carries over.
            onChange={(v) => onChange({ status: v as RoundFormState['status'], statusReason: '' })}
            options={[...INTERVIEW_STATUSES]}
            disabled={disabled}
          />
        </div>
      </div>
      {why && (
        <ReasonSelect id={id('status-reason')} label={why.question} options={why.options} value={round.statusReason}
          onChange={(v) => onChange({ statusReason: v })} disabled={disabled} error={err('status-reason')} />
      )}
      {noteCopy && (
        <div>
          <label htmlFor={id('status-note')} className="form-label mb-1 block">{noteCopy.label}</label>
          <textarea id={id('status-note')} className="input min-h-[72px] max-h-72 [field-sizing:content]" value={round.statusNote} disabled={disabled}
            maxLength={STATUS_NOTE_MAX} placeholder={noteCopy.placeholder}
            onChange={(e) => onChange({ statusNote: e.target.value })} />
        </div>
      )}
      {/* Phones: Date and Start side by side, Duration on its own line (three columns leave ~70 px for the time). */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <label htmlFor={id('date')} className="form-label mb-1 block">Date{req}</label>
          <input id={id('date')} className="input" type="date" value={round.date} disabled={disabled} aria-required
            aria-invalid={invalid('date')} aria-describedby={errId('date')}
            onChange={(e) => onChange({ date: e.target.value })} />
          <FieldError id={`${id('date')}-error`} message={err('date')} />
        </div>
        <div>
          <label htmlFor={id('time')} className="form-label mb-1 block">
            Start{req} {tzLabel && <span className="font-normal text-muted">({tzLabel})</span>}
          </label>
          <input id={id('time')} className="input tabular-nums" type="time" step={300} value={round.time} disabled={disabled} aria-required
            aria-invalid={invalid('time')} aria-describedby={errId('time')}
            onChange={(e) => onChange({ time: e.target.value })} />
          <FieldError id={`${id('time')}-error`} message={err('time')} />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={id('duration')} className="form-label mb-1 block">Duration</label>
          <div className="select-wrapper">
            <select id={id('duration')} className="select focus-ring w-full pr-8" value={round.durationMin} disabled={disabled}
              onChange={(e) => onChange({ durationMin: Number(e.target.value) })}>
              {durations.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}
            </select>
          </div>
        </div>
      </div>
      {reschedule && (
        <RescheduleQuestion id={id('reschedule')} reason={round.rescheduleReason} note={round.rescheduleNote}
          onChange={onChange} disabled={disabled} error={err('reschedule')} />
      )}
      {details ? (
        <RoundDetailsFields round={round} onChange={onChange} disabled={disabled} idPrefix={idPrefix} />
      ) : (
        <div>
          <label htmlFor={id('interviewer')} className="form-label mb-1 block">Interviewer</label>
          <input id={id('interviewer')} className="input" value={round.interviewerName} disabled={disabled}
            placeholder="Name of the interviewer or recruiter"
            onChange={(e) => onChange({ interviewerName: e.target.value })} />
        </div>
      )}
      <CallerFields round={round} onChange={onChange} disabled={disabled} idPrefix={idPrefix} callerEditable={callerEditable} ownerId={ownerId} />
      <div>
        <label htmlFor={id('note')} className="form-label mb-1 block">Notes</label>
        <textarea id={id('note')} className="input min-h-[72px] max-h-80 [field-sizing:content]" value={round.note} disabled={disabled}
          onChange={(e) => onChange({ note: e.target.value })} />
      </div>
    </fieldset>
  );
}
