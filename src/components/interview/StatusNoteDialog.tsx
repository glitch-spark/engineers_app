import { useState } from 'react';
import Modal from '../Modal';
import Button from '../Button';
import { STATUS_NOTE_MAX, statusNotePrompt, statusReasonPrompt } from '../../lib/stageBadge';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { friendlyMessage } from '../../lib/notify';
import ReasonSelect from './ReasonSelect';

/** `reason`: the picked key for Canceled / Rejected, '' for a status that takes none. */
export type StatusAnswer = { note: string; reason: string };

/** Saves the answer; the dialog stays open (busy) until it resolves, and keeps the typed text if it fails. */
export type StatusSave = (answer: StatusAnswer) => Promise<unknown>;

type Ask = {
  status: string;
  round: string;
  note: string;
  reason: string;
  save?: StatusSave;
  resolve: (answer: StatusAnswer | null) => void;
};

/**
 * Asks why a round got its status before saving it: a required reason with optional details (Canceled / Rejected),
 * or the caller's feedback (Passed). `prompt` resolves with the answer, or null when the user backs out.
 * `note` / `reason`: what the round has saved already (an older round may have neither).
 * `save`: run the request inside the dialog — Save shows "Saving…", a failure keeps the dialog open with the reason
 * and the typed text, and the prompt resolves only once it has saved.
 */
export function useStatusNotePrompt() {
  const [ask, setAsk] = useState<Ask | null>(null);

  const prompt = (status: string, round: string, note?: string | null, reason?: string | null, save?: StatusSave) =>
    new Promise<StatusAnswer | null>((resolve) =>
      setAsk({ status, round, note: note || '', reason: reason || '', save, resolve }));

  const finish = (answer: StatusAnswer | null) => {
    ask?.resolve(answer);
    setAsk(null);
  };

  const dialog = ask ? (
    <StatusNoteDialog
      key={`${ask.status}:${ask.round}`}
      status={ask.status}
      round={ask.round}
      initial={ask.note}
      initialReason={ask.reason}
      save={ask.save}
      onSave={finish}
      onCancel={() => finish(null)}
    />
  ) : null;

  return { prompt, dialog, asking: !!ask };
}

function StatusNoteDialog({
  status,
  round,
  initial,
  initialReason,
  save: request,
  onSave,
  onCancel,
}: {
  status: string;
  round: string;
  initial: string;
  initialReason: string;
  save?: StatusSave;
  onSave: (answer: StatusAnswer) => void;
  onCancel: () => void;
}) {
  const copy = statusNotePrompt(status);
  const why = statusReasonPrompt(status);
  const [note, setNote] = useState(initial);
  const [reason, setReason] = useState(why?.options.some((o) => o.value === initialReason) ? initialReason : '');
  const [error, setError] = useState('');
  const { run, pending } = useAsyncAction(
    async (answer: StatusAnswer) => {
      await request?.(answer);
      return answer;
    },
    {
      error: false,
      onSuccess: onSave,
      onError: (err) => setError(friendlyMessage(err, "Couldn't save. Try again.")),
    },
  );
  if (!copy) return null;
  const ready = !why || !!reason;
  const save = () => {
    if (!ready || pending) return;
    setError('');
    void run({ note: note.trim(), reason });
  };

  return (
    <Modal open onClose={onCancel} title={`${copy.title} · ${round}`} busy={pending}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {why && (
          <ReasonSelect id="status-reason" label={why.question} options={why.options} value={reason} onChange={setReason}
            disabled={pending} />
        )}
        <div>
          <label htmlFor="status-note" className="form-label mb-1 block">{copy.label}</label>
          <textarea
            id="status-note"
            autoFocus={!why}
            className="input min-h-[110px] max-h-80 [field-sizing:content]"
            maxLength={STATUS_NOTE_MAX}
            placeholder={copy.placeholder}
            value={note}
            readOnly={pending}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
          />
          <p className="hint mt-1">{copy.hint}</p>
        </div>
        {error && <p role="alert" className="break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
          <Button type="submit" disabled={!ready} busy={pending} busyLabel="Saving…">Save as {copy.statusLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
