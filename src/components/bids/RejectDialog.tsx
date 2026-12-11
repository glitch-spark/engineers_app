import { useEffect, useId, useRef, useState } from 'react';
import * as api from '../../api/endpoints';
import Button from '../Button';
import Modal from '../Modal';

const NOTE_MAX = 500;

/** Reject with a reason (and a note, required for Other). Re-rejecting starts from the bid's current reason and note.
 *  While the rejection saves (`busy`) the dialog can't be closed and Reject shows "Rejecting…". */
export default function RejectDialog({
  bid,
  busy = false,
  onClose,
  onSubmit,
}: {
  bid: api.BidReviewItem | null;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (reason: api.RejectReason, note: string | null) => void;
}) {
  const formId = useId();
  const [reason, setReason] = useState<api.RejectReason | null>(null);
  const [note, setNote] = useState('');
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const again = bid?.status === 'rejected';
    setReason(again ? bid.rejectReason : null);
    setNote(again ? bid.note ?? '' : '');
  }, [bid]);

  // Other has to be explained; the other reasons take an optional note.
  const canReject = reason !== null && (reason !== 'other' || note.trim() !== '');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason !== null && canReject && !busy) onSubmit(reason, note.trim() || null);
  };

  return (
    <Modal
      open={!!bid}
      onClose={onClose}
      title="Reject bid"
      size="sm"
      busy={busy}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form={formId} variant="danger" disabled={!canReject} busy={busy} busyLabel="Rejecting…">
            Reject bid
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <p className="break-words text-sm text-body">{bid?.jobTitle || bid?.jobUrl || 'This bid'} · {bid?.bidderName}</p>
        <fieldset>
          <legend className="form-label mb-1 block">Reason</legend>
          <div className="grid grid-cols-2 gap-2">
            {api.REJECT_REASONS.map((r) => (
              <label key={r.value} className={`choice-card flex items-center justify-center px-2 py-2 text-center text-sm font-medium text-zinc-800 dark:text-zinc-100 ${reason === r.value ? 'choice-card-selected' : ''}`}>
                <input
                  type="radio"
                  name="bid-reject-reason"
                  value={r.value}
                  checked={reason === r.value}
                  onChange={() => {
                    setReason(r.value);
                    if (r.value === 'other') noteRef.current?.focus();
                  }}
                  className="sr-only"
                />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="bid-reject-note" className="form-label mb-1 block">
            {reason === 'other' ? 'Note (required for Other)' : 'Note (optional)'}
          </label>
          <textarea
            id="bid-reject-note"
            ref={noteRef}
            className="input w-full resize-y text-sm [field-sizing:content] min-h-[4.5rem] max-h-60"
            rows={3}
            maxLength={NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required={reason === 'other'}
          />
        </div>
      </form>
    </Modal>
  );
}
