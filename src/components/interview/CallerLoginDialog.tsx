import { useId, useState } from 'react';
import * as api from '../../api/endpoints';
import type { Caller } from '../../api/endpoints';
import Modal from '../Modal';
import Button from '../Button';
import { friendlyMessage, notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';

const MIN_LENGTH = 6;

/** Create a desktop app login for a caller, or reset their password. */
export default function CallerLoginDialog({ caller, mode, onClose, onSaved }: {
  caller: Caller;
  mode: 'create' | 'reset';
  onClose: () => void;
  onSaved: () => void;
}) {
  const [password, setPassword] = useState(api.DEFAULT_CALLER_PASSWORD);
  const [error, setError] = useState('');
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const create = mode === 'create';
  const reopen = !create && caller.login?.state === 'closed';
  const confirmLabel = create ? 'Create login' : reopen ? 'Reset and reopen' : 'Reset password';
  const busyLabel = create ? 'Creating login…' : 'Resetting…';
  const trimmed = password.trim();
  const hintId = `${fieldId}-hint`;

  // One request at a time; the dialog can't be closed while it runs; a refusal stays in the dialog.
  const { run, pending } = useAsyncAction(
    () => api.setCallerLogin(caller._id, { action: 'set', password: trimmed }),
    {
      error: false,
      onSuccess: () => {
        notify.success(create ? `Login created for ${caller.name}` : reopen ? `Password reset and login reopened for ${caller.name}` : `Password reset for ${caller.name}`);
        onSaved();
        onClose();
      },
      onError: (err) => setError(friendlyMessage(err, 'Failed to save the password')),
    },
  );

  const submit = () => {
    if (trimmed.length < MIN_LENGTH) return;
    setError('');
    void run();
  };

  return (
    <Modal open onClose={onClose} busy={pending} title={create ? `Create a login for ${caller.name}` : reopen ? `Reset ${caller.name}'s password and reopen the login` : `Reset ${caller.name}'s password`} size="sm">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="break-words text-sm text-body">
          They sign in to the desktop app with the name <strong>{caller.name}</strong> and this password, and can change it in Settings.
        </p>
        {!create && <p className="text-sm text-body">Resetting signs them out of the desktop app.</p>}
        {reopen && <p className="text-sm text-body">Their login is closed. Resetting reopens it.</p>}
        <div>
          <label htmlFor={fieldId} className="form-label mb-1 block">Password</label>
          <input
            id={fieldId}
            type="text"
            className="input w-full text-sm"
            value={password}
            autoComplete="off"
            spellCheck={false}
            readOnly={pending}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p id={hintId} className="hint mt-1">6 characters or more.</p>
          {error && <p id={errorId} role="alert" className="mt-1 break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" disabled={trimmed.length < MIN_LENGTH} busy={pending} busyLabel={busyLabel}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
