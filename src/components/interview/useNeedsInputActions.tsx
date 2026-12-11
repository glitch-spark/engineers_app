import { useRef, useState, type ReactNode } from 'react';
import * as api from '../../api/endpoints';
import type { NeedsInputItem } from '../../api/endpoints';
import { formatInZone, parseServerTime } from '../../lib/interviewTimezone';
import { notify } from '../../lib/notify';
import { interviewStatusLabel, stageLabel } from '../../lib/stageBadge';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import Button from '../Button';
import RescheduleDialog from './RescheduleDialog';
import { useStatusNotePrompt } from './StatusNoteDialog';

const DAY_MS = 86400000;
export const needsInputKey = (row: NeedsInputItem) => `${row.interviewId}:${row.roundId}`;

/** Whole days since the round ended (since it started, when the server sent no end time); null for a bad date. */
export function daysWithoutResult(row: NeedsInputItem): number | null {
  const days = Math.floor((Date.now() - parseServerTime(row.endsAt || row.scheduledAt).getTime()) / DAY_MS);
  return isNaN(days) ? null : days;
}

/** "Nov 6" in `tz`; '' for a missing or bad date. */
export function shortDay(iso: string | null | undefined, tz: string): string {
  const d = iso ? parseServerTime(iso) : null;
  return d && !isNaN(d.getTime()) ? formatInZone(d, tz, { month: 'short', day: 'numeric' }) : '';
}

/**
 * What a round waiting on its owner can be answered with, shared by the Interviews page's "Needs your input" and
 * Home's "Interviews waiting on you": the saves, the feedback / reason and Change time dialogs (render `dialog`) and the buttons.
 * `onSaved` refetches the list the row is in; the row's controls stay disabled (`isSaving`) until it settles.
 */
export function useNeedsInputActions(onSaved: () => unknown) {
  const { tz } = useInterviewTimezone();
  const { prompt, dialog: statusDialog } = useStatusNotePrompt();
  // Row key → the label of the button whose save is running (that one spins; the row's others are disabled).
  const [saving, setSaving] = useState<Record<string, string>>({});
  const running = useRef(new Set<string>()); // in step with `saving`, but already set on a second click in the same tick
  const [moving, setMoving] = useState<NeedsInputItem | null>(null); // the round in the Change time dialog
  const isSaving = (row: NeedsInputItem) => needsInputKey(row) in saving;

  /**
   * One save per row at a time; the row stays disabled until the list has refreshed (the row leaves it).
   * `inDialog`: the status dialog shows a failure itself (it stays open with the typed text), so it is thrown, not toasted.
   */
  const run = async (row: NeedsInputItem, label: string, send: () => Promise<unknown>, inDialog = false) => {
    const key = needsInputKey(row);
    if (running.current.has(key)) return;
    running.current.add(key);
    setSaving((s) => ({ ...s, [key]: label }));
    try {
      try {
        await send();
      } catch (err) {
        if (inDialog) throw err;
        notify.error(err, 'Failed to save');
        return;
      }
      notify.success('Saved');
      try {
        await onSaved();
      } catch {
        /* the save went through; the list shows it on its next refresh */
      }
    } finally {
      running.current.delete(key);
      setSaving((s) => {
        const next = { ...s };
        delete next[key];
        return next;
      });
    }
  };

  const setStatus = (row: NeedsInputItem, label: string, body: api.InterviewStageInput) =>
    run(row, label, () => api.updateInterviewStage(row.interviewId, row.roundId, body));

  /** Records "I followed up with the company". */
  const followUp = (row: NeedsInputItem) =>
    run(row, 'I followed up', () => api.followUpInterviewStage(row.interviewId, row.roundId));

  /** Passed asks for optional feedback; Rejected / Canceled for the reason. The dialog saves, and stays open if that
   *  fails, so the typed reason is never lost. */
  const ask = async (row: NeedsInputItem, status: string) => {
    const label = row.need === 'reason' ? 'Add reason' : interviewStatusLabel(status);
    await prompt(status, `${row.companyName || 'Interview'} · ${stageLabel(row.stage)}`, undefined, undefined, (answer) =>
      run(row, label, () => api.updateInterviewStage(row.interviewId, row.roundId, row.need === 'reason'
        // The round keeps its status, and its note unless details were typed here.
        ? { statusReason: answer.reason, ...(answer.note ? { statusNote: answer.note } : {}) }
        : { status, statusNote: answer.note, ...(answer.reason ? { statusReason: answer.reason } : {}) }), true));
  };

  const button = (row: NeedsInputItem, label: string, onClick: () => unknown): ReactNode => (
    <Button key={label} variant="outline" size="sm" disabled={isSaving(row)} busy={saving[needsInputKey(row)] === label} onClick={onClick}>
      {label}
    </Button>
  );

  /** Passed / Rejected, after "No, close as rejected" on a round whose follow-up got no answer. */
  const resultButtons = (row: NeedsInputItem): ReactNode[] => [
    ...(row.need === 'heard_back'
      ? [button(row, 'No, close as rejected', () => setStatus(row, 'No, close as rejected', { status: 'rejected', statusReason: 'no_answer' }))]
      : []),
    button(row, 'Passed', () => ask(row, 'passed')),
    button(row, 'Rejected', () => ask(row, 'rejected')),
  ];

  /** The answers to "How did it go?" for a round whose time has passed. */
  const outcomeButtons = (row: NeedsInputItem): ReactNode[] => [
    button(row, 'Completed', () => setStatus(row, 'Completed', { status: 'completed' })),
    button(row, 'Passed', () => ask(row, 'passed')),
    button(row, 'Rejected', () => ask(row, 'rejected')),
    button(row, 'Rescheduled', () => setMoving(row)),
    button(row, 'Canceled', () => ask(row, 'canceled')),
  ];

  const dialog = (
    <>
      {statusDialog}
      {moving && (
        <RescheduleDialog
          open
          // The dialog reads only the round's id, stage, status and time, all of which the row carries.
          interview={{
            _id: moving.interviewId,
            stageHistory: [{ id: moving.roundId, stage: moving.stage, status: moving.status, scheduledAt: moving.scheduledAt }],
          }}
          roundId={moving.roundId}
          tz={tz}
          onClose={() => setMoving(null)}
          onSaved={() => {
            setMoving(null);
            void onSaved();
          }}
        />
      )}
    </>
  );

  return { dialog, isSaving, followUp, ask, button, resultButtons, outcomeButtons };
}
