import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import Button from './Button';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from '../lib/useDialog';
import { DRAWER_CLOSE_MS, inertWhile, useLastOpenValue, usePresence } from '../lib/motion';
import { useConfirmDialog } from './useConfirmDialog';

/** Right-hand slide-in dialog under the top bar (full width on phones), rendered at the end of `<body>`.
 *  `dirty` asks before discarding unsaved changes; `busy` (a save is running) keeps it open. */
export default function SidePanel({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  dirty = false,
  wide = false,
  busy = false,
  cancelLabel,
  cancelSize = 'md',
  flushTop = false,
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** The footer buttons. A function receives the guarded Cancel button (see `cancelLabel`) to place itself. */
  footer?: ReactNode | ((cancel: ReactNode) => ReactNode);
  dirty?: boolean;
  /** Room for two columns. */
  wide?: boolean;
  /** A save is running: Escape, the overlay and the X do nothing. */
  busy?: boolean;
  /** Adds a footer Cancel with this label that closes through the same guard as the X: a dirty form asks first, a
   *  running save keeps the panel open. Without a function `footer` it comes first, before the footer's own buttons. */
  cancelLabel?: string;
  /** Match the footer's own buttons: `sm` when they are `btn-sm`. */
  cancelSize?: 'md' | 'sm';
  /** The panel covers the whole viewport height (a page without the top bar, such as the interview page), instead of
   *  starting under the top bar. */
  flushTop?: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const { mounted, closing, phase } = usePresence(open, DRAWER_CLOSE_MS);
  // Slides out showing what it showed, even when the parent has already cleared the record.
  const shown = useLastOpenValue(open, { title, subtitle, children, footer, cancelLabel });
  const [confirm, discardDialog, dismissDiscard] = useConfirmDialog();
  const latest = useRef({ dirty, busy, onClose });
  latest.current = { dirty, busy, onClose };
  const asking = useRef(false);

  const requestClose = useCallback(async () => {
    if (latest.current.busy || asking.current) return;
    if (latest.current.dirty) {
      asking.current = true;
      const discard = await confirm({
        title: 'Discard unsaved changes?',
        body: "Your changes in this panel haven't been saved.",
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      asking.current = false;
      if (!discard) return;
    }
    latest.current.onClose();
  }, [confirm]);

  // Closed from outside (a route change) while the question is up: drop the question with it.
  useEffect(() => {
    if (!open) dismissDiscard();
  }, [open, dismissDiscard]);

  useDialog(open, panelRef, () => void requestClose());

  const cancelButton = shown.cancelLabel ? (
    <Button variant="outline" size={cancelSize} onClick={() => void requestClose()} disabled={busy}>
      {shown.cancelLabel}
    </Button>
  ) : null;
  const footerContent =
    typeof shown.footer === 'function' ? (
      shown.footer(cancelButton)
    ) : shown.footer || cancelButton ? (
      <>
        {cancelButton}
        {shown.footer}
      </>
    ) : null;
  const top = flushTop ? 'top-0' : 'top-16';

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className={`drawer-overlay ${top} ${phase}`} aria-hidden="true" onClick={() => void requestClose()} {...inertWhile(closing)} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`drawer ${top} right-0 w-full ${wide ? 'sm:max-w-4xl' : 'sm:max-w-2xl'} ${phase}`}
        {...inertWhile(closing)}
      >
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate font-semibold text-strong">{shown.title}</h2>
            {shown.subtitle && <div className="mt-0.5 text-sm text-muted">{shown.subtitle}</div>}
          </div>
          <button type="button" onClick={() => void requestClose()} disabled={busy} className="btn-icon" title="Close panel" aria-label="Close panel">
            <X size={16} aria-hidden />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain p-4">{shown.children}</div>
        {footerContent && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/80">
            {footerContent}
          </footer>
        )}
      </aside>
      {discardDialog}
    </>,
    document.body,
  );
}
