import type { RefObject } from 'react';
import { Check, X } from 'lucide-react';
import { REJECT_REASONS, type RejectReason } from '../../api/endpoints';
import Button from '../Button';
import Spinner from '../Spinner';
import Kbd from './Kbd';

const NOTE_MAX = 500;

/** What a decision in flight was started by: its button shows the spinner, the others wait. */
export type ReviewAction = 'approve' | RejectReason;

/** Approve, and Reject with its reason buttons and note (required for Other). */
export default function ReviewActions({
  busy,
  running = null,
  rejectOpen,
  otherChosen,
  note,
  noteRef,
  onNote,
  onApprove,
  onToggleReject,
  onReason,
  onSubmitOther,
}: {
  busy: boolean;
  /** The decision being saved (null while idle or for Undo). */
  running?: ReviewAction | null;
  rejectOpen: boolean;
  otherChosen: boolean;
  note: string;
  noteRef: RefObject<HTMLInputElement>;
  onNote: (note: string) => void;
  onApprove: () => void;
  onToggleReject: () => void;
  onReason: (reason: RejectReason) => void;
  onSubmitOther: (e: React.FormEvent) => void;
}) {
  return (
    <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="success"
          disabled={busy}
          busy={running === 'approve'}
          busyLabel="Approving…"
          icon={<Check size={16} aria-hidden />}
          onClick={onApprove}
        >
          Approve <Kbd onColor>A</Kbd>
        </Button>
        <button
          type="button"
          className={rejectOpen ? 'btn-danger' : 'btn-outline'}
          aria-expanded={rejectOpen}
          aria-controls="focus-reject"
          disabled={busy}
          onClick={onToggleReject}
        >
          <X size={16} aria-hidden /> Reject <Kbd onColor={rejectOpen}>R</Kbd>
        </button>
      </div>
      {rejectOpen && (
        <form id="focus-reject" onSubmit={onSubmitOther} className="space-y-2">
          <div role="group" aria-label="Reject reason" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {REJECT_REASONS.map((r) => {
              const saving = running === r.value && r.value !== 'other';
              return (
                <button
                  key={r.value}
                  type="button"
                  className={`btn-outline btn-sm justify-between text-left ${
                    r.value === 'other' && otherChosen ? 'border-red-600 text-red-800 dark:border-red-500 dark:text-red-300' : ''
                  }`}
                  aria-pressed={r.value === 'other' ? otherChosen : undefined}
                  aria-busy={saving || undefined}
                  disabled={busy}
                  onClick={() => onReason(r.value)}
                >
                  <span>{r.label}{r.value === 'other' ? '…' : ''}</span>
                  {saving ? <Spinner size="xs" /> : <Kbd>{r.key}</Kbd>}
                </button>
              );
            })}
          </div>
          <label htmlFor="focus-reject-note" className="form-label block">
            {otherChosen ? 'Note (required for Other)' : 'Note (optional, type it before picking a reason)'}
          </label>
          <input
            id="focus-reject-note"
            ref={noteRef}
            className="input w-full text-sm"
            maxLength={NOTE_MAX}
            autoComplete="off"
            value={note}
            required={otherChosen}
            onChange={(e) => onNote(e.target.value)}
            // Esc leaves the field so the reason keys work again (the overlay leaves this Escape to the field).
            data-keep-escape
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur();
            }}
          />
          {otherChosen && (
            <Button
              type="submit"
              variant="danger"
              size="sm"
              className="w-full"
              disabled={busy || !note.trim()}
              busy={running === 'other'}
              busyLabel="Rejecting…"
            >
              Reject as Other
            </Button>
          )}
        </form>
      )}
    </div>
  );
}
