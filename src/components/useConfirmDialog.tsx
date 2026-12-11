import { type ReactElement, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { useAsyncAction } from '../lib/useAsyncAction';
import { friendlyMessage } from '../lib/notify';

export type ConfirmOptions = {
  title: string;
  body: ReactNode;
  /** Verb + noun: "Delete profile". Defaults to "Delete". */
  confirmLabel?: string;
  /** Defaults to the confirm verb + "…" ("Deleting profile…"). */
  busyLabel?: string;
  /** `danger` (the default) starts on Cancel and colours the confirm button red. */
  tone?: 'danger' | 'default';
  /** The request to run on confirm. The dialog stays open with a busy button while it runs (a second click is
   *  ignored), closes when it succeeds and shows the error when it fails. */
  action?: () => Promise<unknown>;
  /** Why the confirm button is disabled (it stays disabled while this is set). */
  disabledReason?: string;
  /** Where focus goes on close when the control that opened the question is gone (a closed menu or popover). */
  fallbackFocus?: RefObject<HTMLElement>;
};

type Question = { opts: ConfirmOptions; resolve: (ok: boolean) => void };

const FAILED = 'Something went wrong. Try again.';

/**
 * Ask before doing something, instead of `window.confirm`:
 *
 *   const [confirm, confirmDialog] = useConfirmDialog();
 *   if (await confirm({ title: 'Delete profile?', body: '…', confirmLabel: 'Delete profile', action: () => api.deleteProfile(id) })) …
 *   return <>…{confirmDialog}</>;
 *
 * Resolves `true` once confirmed (and, with `action`, once it succeeded), `false` on Cancel, Escape or the backdrop.
 * `dismiss()` answers an open question with `false` (for example when the view behind it closes).
 */
export function useConfirmDialog(): [
  confirm: (opts: ConfirmOptions) => Promise<boolean>,
  dialog: ReactElement | null,
  dismiss: () => void,
] {
  // The last question stays in state after it is answered, so its text doesn't vanish while the dialog animates out.
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Question | null>(null);

  const settle = useCallback((q: Question, ok: boolean) => {
    if (current.current === q) {
      current.current = null;
      setOpen(false);
    }
    q.resolve(ok);
  }, []);

  const { run, pending } = useAsyncAction(
    async (q: Question) => {
      await q.opts.action?.();
      return q;
    },
    {
      error: false,
      onSuccess: (q) => settle(q, true),
      onError: (err) => setError(friendlyMessage(err, FAILED)),
    },
  );

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        current.current?.resolve(false); // a new question replaces one nobody answered
        const q = { opts, resolve };
        current.current = q;
        setQuestion(q);
        setError(null);
        setOpen(true);
      }),
    [],
  );

  const dismiss = useCallback(() => {
    if (current.current) settle(current.current, false);
  }, [settle]);

  // Unmounted with a question open: answer "no" rather than leave the caller waiting forever.
  useEffect(() => () => current.current?.resolve(false), []);

  const onConfirm = () => {
    const q = current.current;
    if (!q) return;
    if (!q.opts.action) {
      settle(q, true);
      return;
    }
    setError(null);
    void run(q);
  };

  const onCancel = () => {
    if (current.current && !pending) settle(current.current, false);
  };

  const dialog = question && (
    <ConfirmDialog
      open={open}
      title={question.opts.title}
      body={question.opts.body}
      confirmLabel={question.opts.confirmLabel}
      tone={question.opts.tone}
      busy={pending}
      busyLabel={question.opts.busyLabel}
      error={error}
      disabledReason={question.opts.disabledReason}
      fallbackFocus={question.opts.fallbackFocus}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );

  return [confirm, dialog, dismiss];
}
