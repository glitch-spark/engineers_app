import { type ReactNode, useRef } from 'react';
import Modal from './Modal';
import Button from './Button';

const ING: Record<string, string> = {
  Delete: 'Deleting', Remove: 'Removing', Discard: 'Discarding', Archive: 'Archiving', Approve: 'Approving',
  Reject: 'Rejecting', Save: 'Saving', Run: 'Running', Stop: 'Stopping', Cancel: 'Canceling', Send: 'Sending',
  Publish: 'Publishing', Move: 'Moving', Skip: 'Skipping', Hide: 'Hiding', Restore: 'Restoring', Reset: 'Resetting',
  Import: 'Importing', Export: 'Exporting', Download: 'Downloading', Generate: 'Generating', Create: 'Creating',
  Update: 'Updating', Revoke: 'Revoking', Regenerate: 'Regenerating', Apply: 'Applying', Tailor: 'Tailoring',
};

/** The busy text for a confirm button: its verb + "…" ("Delete profile" → "Deleting profile…"); an unknown verb keeps
 *  the label ("Mark ready…"). Never a generic "Working…". */
export function busyLabelFor(confirmLabel: string): string {
  const [verb, ...rest] = confirmLabel.split(' ');
  const ing = ING[verb];
  return `${ing ? [ing, ...rest].join(' ') : confirmLabel}…`;
}

/** Small confirm/cancel dialog (one style for every destructive action). Prefer `useConfirmDialog`, which wires the
 *  busy state and the error for you. */
export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = 'Delete',
  tone = 'danger',
  busy = false,
  busyLabel,
  error,
  disabledReason,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'default';
  /** The request is running: the confirm button spins, nothing closes the dialog. */
  busy?: boolean;
  /** Confirm button text while busy; defaults to the confirm verb + "…" ("Deleting…"). */
  busyLabel?: string;
  /** Why the last attempt failed, shown above the buttons. */
  error?: ReactNode;
  /** When set, the confirm button is disabled and this explains why. */
  disabledReason?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      busy={busy}
      initialFocus={tone === 'danger' ? cancelRef : undefined}
    >
      <div className="space-y-4">
        <div className="text-sm text-body">{body}</div>
        {disabledReason && <p className="text-sm text-muted">{disabledReason}</p>}
        {error && (
          <div role="alert" className="break-words text-sm text-red-700 dark:text-red-400">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button ref={cancelRef} variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            disabled={!!disabledReason}
            busy={busy}
            busyLabel={busyLabel ?? busyLabelFor(confirmLabel)}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
