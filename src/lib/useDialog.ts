import { type RefObject, useEffect, useRef } from 'react';

const TABBABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';

/** What Tab can reach inside `root`: skips disabled controls, `tabindex="-1"` and anything under `[hidden]` or
 *  `[inert]`. */
function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]'),
  );
}

// Widgets that close themselves on Escape: an open menu (often portaled outside the dialog), a listbox, an open
// combobox, or a container that marks itself (an inline picker).
const OWN_ESCAPE = '[role="menu"], [role="listbox"], [role="combobox"][aria-expanded="true"], [data-keep-escape]';

/** Focus the first candidate that is still on the page and can take focus; the page's main area is the last resort. */
function restoreFocus(candidates: (Element | null | undefined)[]) {
  for (const el of candidates) {
    if (!(el instanceof HTMLElement) || !el.isConnected || el === document.body) continue;
    el.focus();
    if (document.activeElement === el) return;
  }
  document.getElementById('main')?.focus({ preventScroll: true });
}

// Dialogs can stack (a Modal opened from a drawer): only the topmost one handles keys,
// and page scroll unlocks when the last one closes.
const stack: object[] = [];

/**
 * Keyboard behaviour shared by every modal surface (Modal, side panels, drawers):
 * moves focus into the panel on open, traps Tab inside it, closes on Escape,
 * locks page scroll, and returns focus to whatever opened it on close — or, when that control is gone (a deleted
 * row, a closed menu), to `fallbackFocus`, else to `#main`.
 *
 * The panel element should have `role="dialog"`, `aria-modal="true"`,
 * `aria-labelledby` and `tabIndex={-1}`.
 */
export function useDialog(
  open: boolean,
  panelRef: RefObject<HTMLElement>,
  onClose: () => void,
  { initialFocus, fallbackFocus }: { initialFocus?: RefObject<HTMLElement>; fallbackFocus?: RefObject<HTMLElement> } = {},
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const opener = document.activeElement;
    const panel = panelRef.current;
    (initialFocus?.current ?? panel)?.focus();
    const token = {};
    stack.push(token);
    document.documentElement.classList.add('dialog-open');

    const onKeyDown = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.(OWN_ESCAPE)) return;
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;

      const focusable = tabbables(panel);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      stack.splice(stack.indexOf(token), 1);
      if (stack.length === 0) document.documentElement.classList.remove('dialog-open');
      restoreFocus([opener, fallbackFocus?.current]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
