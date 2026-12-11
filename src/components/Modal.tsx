import { type ReactNode, type RefObject, useCallback, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from '../lib/useDialog';
import { MODAL_CLOSE_MS, inertWhile, useLastOpenValue, usePresence } from '../lib/motion';

/**
 * Centred dialog for short, focused tasks. Escape, the backdrop and the X close it — except while `busy` (a save is
 * running), when they do nothing and the X shows disabled. `footer` is a right-aligned button bar under the scrolling
 * body; `initialFocus` is the control to focus on open (the first field, or Cancel in a destructive question).
 * Closing plays the exit transition (showing the content it had open), then unmounts.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  size = 'default',
  busy = false,
  footer,
  initialFocus,
  fallbackFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: 'default' | 'sm' | 'lg';
  busy?: boolean;
  footer?: ReactNode;
  initialFocus?: RefObject<HTMLElement>;
  /** Where focus goes on close when the control that opened the dialog is gone (a closed menu or popover). */
  fallbackFocus?: RefObject<HTMLElement>;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  const { mounted, closing, phase } = usePresence(open, MODAL_CLOSE_MS);
  const shown = useLastOpenValue(open, { title, children, footer });
  const requestClose = useCallback(() => {
    if (!busyRef.current) onCloseRef.current();
  }, []);

  useDialog(open, panelRef, requestClose, { initialFocus, fallbackFocus });

  if (!mounted || typeof document === 'undefined') return null;

  const compact = size === 'sm';
  const large = size === 'lg';
  const widthClass = large ? 'max-w-4xl' : compact ? 'max-w-sm' : 'max-w-xl';
  const heightClass = large ? 'h-[calc(100dvh-1.5rem)]' : 'max-h-[min(90dvh,720px)]';
  const padding = compact ? 'px-4 py-3' : 'px-5 py-4';

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6" {...inertWhile(closing)}>
      <button
        type="button"
        className={`modal-overlay ${phase}`}
        onClick={requestClose}
        aria-label="Close dialog"
        tabIndex={-1}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`t-modal relative z-[81] flex w-full flex-col overflow-hidden outline-none ${heightClass} ${widthClass} ${phase}`}
      >
        <div className={`flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200/80 dark:border-zinc-800 ${padding}`}>
          <h2 id={titleId} className={compact ? 'text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50' : 'section-title'}>
            {shown.title}
          </h2>
          <button type="button" onClick={requestClose} disabled={busy} className="btn-icon -mr-1.5 -mt-1 h-9 w-9" aria-label="Close">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${large ? 'flex flex-col' : ''} ${padding}`}>{shown.children}</div>
        {shown.footer && (
          <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/80 ${compact ? 'px-4' : 'px-5'} py-3`}>
            {shown.footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
