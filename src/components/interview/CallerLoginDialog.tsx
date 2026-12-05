import { useId, useRef, useState } from 'react';
import * as api from '../../api/endpoints';
import type { Caller } from '../../api/endpoints';
import Modal from '../Modal';
import { notify } from '../../lib/notify';

const MIN_LENGTH = 6;

/** Create a desktop app login for a caller, or reset their password. */
export default function CallerLoginDialog({ caller, mode, onClose, onSaved }: {
  caller: Caller;
  mode: 'create' | 'reset';
  onClose: () => void;
  onSaved: () => void;
}) {
  const [password, setPassword] = useState(api.DEFAULT_CALLER_PASSWORD);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const create = mode === 'create';
  const confirmLabel = create ? 'Create login' : 'Reset password';

  const submit = async () => {
    if (inFlight.current || password.length < MIN_LENGTH) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await api.setCallerLogin(caller._id, { action: 'set', password });
      notify.success(create ? `Login created for ${caller.name}` : `Password reset for ${caller.name}`);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Failed to save the password');
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={create ? `Create a login for ${caller.name}` : `Reset ${caller.name}'s password`} size="sm">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <p className="text-sm text-body">
          They sign in to the desktop app with the name <strong>{caller.name}</strong> and this password, and can change it in Settings.
        </p>
        <div>
          <label htmlFor={fieldId} className="mb-1 block text-sm font-medium text-strong">Password</label>
          <input
            id={fieldId}
            type="text"
            className="input w-full text-sm"
            value={password}
            autoComplete="off"
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="mt-1 text-xs text-muted">6 characters or more.</p>
          {error && <p id={errorId} role="alert" className="mt-1 text-sm text-red-700 dark:text-red-400">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline text-sm" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn text-sm" disabled={busy || password.length < MIN_LENGTH}>{confirmLabel}</button>
        </div>
      </form>
    </Modal>
  );
}
