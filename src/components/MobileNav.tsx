import { useEffect, useRef, type MouseEvent } from 'react';
import { X } from 'lucide-react';
import { NavSections } from './Sidebar';

export const MOBILE_NAV_ID = 'mobile-nav';

/**
 * The menu below md: a modal `<dialog>` sheet from the left with every label visible (the icon-only rail hid them in
 * hover titles touch users never see). Modern Web Guidance `navigation-drawer`: `showModal()` makes the page inert,
 * Escape closes it and focus returns to the menu button; the Close button takes focus on open. A click on the
 * backdrop or a link closes it too.
 */
export default function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', ''); // jsdom
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);

  // A click on the ::backdrop targets the dialog itself; test the pointer, not the target, because the dialog's own
  // box is also the target for clicks on gaps inside it.
  const onClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
  };

  return (
    <dialog ref={ref} id={MOBILE_NAV_ID} aria-label="Menu" className="nav-drawer" onClose={onClose} onClick={onClick}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between px-4 pb-2 pt-3">
          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Menu</span>
          <button
            type="button"
            className="shell-icon-btn h-10 w-10"
            aria-label="Close menu"
            title="Close menu"
            autoFocus
            onClick={onClose}
          >
            <X aria-hidden size={20} />
          </button>
        </div>
        <nav aria-label="Main" className="flex-1 overflow-y-auto overscroll-contain px-3 pb-6">
          <NavSections onNavigate={onClose} />
        </nav>
      </div>
    </dialog>
  );
}
