import { useCallback, useEffect, useRef, type ReactElement } from 'react';
import { useConfirmDialog } from './useConfirmDialog';

/**
 * The close guard `SidePanel dirty` has, for a `Modal` form: pass the result's `requestClose` as the Modal's `onClose`
 * and to its Cancel button, and render `dialog` once. A clean form closes at once; a dirty one asks "Discard unsaved
 * changes?" first (Escape, the backdrop, the X and Cancel all go through it). Nothing happens while `busy`.
 *
 *   const [requestClose, discardDialog] = useModalDiscardGuard(isDirty, () => setOpen(false), { open, busy: save.pending });
 */
export function useModalDiscardGuard(
  dirty: boolean,
  close: () => void,
  { open, busy = false }: { open: boolean; busy?: boolean },
): [requestClose: () => void, dialog: ReactElement | null] {
  const [confirm, dialog, dismiss] = useConfirmDialog();
  const latest = useRef({ dirty, busy, close });
  latest.current = { dirty, busy, close };
  const asking = useRef(false);

  const requestClose = useCallback(async () => {
    if (latest.current.busy || asking.current) return;
    if (latest.current.dirty) {
      asking.current = true;
      const discard = await confirm({
        title: 'Discard unsaved changes?',
        body: "Your changes in this dialog haven't been saved.",
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      asking.current = false;
      if (!discard) return;
    }
    latest.current.close();
  }, [confirm]);

  useEffect(() => {
    if (!open) dismiss();
  }, [open, dismiss]);

  return [() => void requestClose(), dialog];
}
