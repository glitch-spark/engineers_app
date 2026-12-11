import { useState } from 'react';
import * as api from '../../api/endpoints';
import { fromZoned, parseServerTime, zoneAbbrev, zonedDateKey, zonedTime } from '../../lib/interviewTimezone';
import { normalizeInterviewStatus, stageLabel } from '../../lib/stageBadge';
import { reschedulePayload, startMoved } from '../../lib/interviewForm';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { RescheduleQuestion } from './ReasonSelect';
import Modal from '../Modal';
import Button from '../Button';
import type { Interview } from './types';

/**
 * Changes only the time of one round, for an interview manager who cannot open the full round form.
 * Sends `scheduledAt` and, for a scheduled round, why it was rescheduled: the server refuses a manager's PATCH that
 * carries any other round field.
 */
export default function RescheduleDialog({
  open,
  interview,
  roundId,
  tz,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Only the id and the round are read, so a caller without the whole interview can pass just those. */
  interview: Pick<Interview, '_id' | 'stageHistory'>;
  roundId: string;
  tz: string;
  onClose: () => void;
  onSaved: (saved: Interview) => void;
}) {
  const entry = interview.stageHistory?.find((e) => e.id === roundId);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open && !!entry} onClose={onClose} title={`Change time · ${stageLabel(entry?.stage)}`} size="sm" busy={busy}>
      {entry && (
        <RescheduleForm
          key={`${interview._id}:${roundId}`}
          interview={interview}
          roundId={roundId}
          scheduledAt={entry.scheduledAt}
          scheduled={normalizeInterviewStatus(entry.status) === 'scheduled'}
          tz={tz}
          onClose={onClose}
          onSaved={onSaved}
          onBusy={setBusy}
        />
      )}
    </Modal>
  );
}

function RescheduleForm({
  interview,
  roundId,
  scheduledAt,
  scheduled,
  tz,
  onClose,
  onSaved,
  onBusy,
}: {
  interview: Pick<Interview, '_id'>;
  roundId: string;
  scheduledAt?: string | null;
  scheduled: boolean;
  tz: string;
  onClose: () => void;
  onSaved: (saved: Interview) => void;
  /** The save is running: the dialog can't be closed meanwhile. */
  onBusy: (busy: boolean) => void;
}) {
  const start = scheduledAt ? parseServerTime(scheduledAt) : null;
  const [date, setDate] = useState(start ? zonedDateKey(start, tz) : '');
  const [time, setTime] = useState(start ? zonedTime(start, tz) : '');
  const [why, setWhy] = useState({ rescheduleReason: '', rescheduleNote: '' });
  // Asked only when a scheduled round's start really changes.
  const asks = scheduled && startMoved(scheduledAt, date, time, tz);
  const ready = !!date && !!time && (!asks || !!why.rescheduleReason);
  // The zone's abbreviation on the picked day (EST or EDT), as the round form shows it.
  const zone = zoneAbbrev(date ? fromZoned(date, time || '12:00', tz) : new Date(), tz);

  const { run, pending } = useAsyncAction(
    async () => {
      onBusy(true);
      try {
        return await api.updateInterviewStage(interview._id, roundId, {
          scheduledAt: fromZoned(date, time, tz).toISOString(),
          ...(asks ? reschedulePayload(why.rescheduleReason, why.rescheduleNote) : {}),
        });
      } finally {
        onBusy(false);
      }
    },
    { success: 'Time updated', error: 'Failed to change the time', onSuccess: (saved) => onSaved(saved as unknown as Interview) },
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void run();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="reschedule-date" className="form-label mb-1 block">Date</label>
          <input id="reschedule-date" type="date" className="input" required value={date} disabled={pending}
            onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label htmlFor="reschedule-time" className="form-label mb-1 block">
            Time{zone && <span className="font-normal text-muted"> ({zone})</span>}
          </label>
          <input id="reschedule-time" type="time" step={300} className="input tabular-nums" required value={time} disabled={pending}
            onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      {asks && (
        <RescheduleQuestion id="reschedule-reason" reason={why.rescheduleReason} note={why.rescheduleNote} disabled={pending}
          onChange={(p) => setWhy((w) => ({ ...w, ...p }))} />
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
        <Button type="submit" disabled={!ready} busy={pending} busyLabel="Saving…">Save</Button>
      </div>
    </form>
  );
}
