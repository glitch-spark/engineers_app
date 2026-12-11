import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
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
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  dirty?: boolean;
  /** Room for two columns. */
  wide?: boolean;
  /** A save is running: Escape, the overlay and the X do nothing. */
  busy?: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const { mounted, closing, phase } = usePresence(open, DRAWER_CLOSE_MS);
  // Slides out showing what it showed, even when the parent has already cleared the record.
  const shown = useLastOpenValue(open, { title, subtitle, children, footer });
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

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className={`drawer-overlay top-16 ${phase}`} aria-hidden="true" onClick={() => void requestClose()} {...inertWhile(closing)} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`drawer top-16 right-0 w-full ${wide ? 'sm:max-w-4xl' : 'sm:max-w-2xl'} ${phase}`}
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
        {shown.footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/80">
            {shown.footer}
          </footer>
        )}
      </aside>
      {discardDialog}
    </>,
    document.body,
  );
}
