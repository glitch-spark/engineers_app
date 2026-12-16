import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import Spinner from './Spinner';

/** `hint`: a muted second line under the label (the item's name stays the label). `disabled`: shown but not
 *  selectable. `busy`: its action is running (spinner, can't be picked again). */
export type ActionItem = { label: string; onSelect: () => void; danger?: boolean; hint?: string; disabled?: boolean; busy?: boolean };

const ITEM_PX = 34;
const HINT_PX = 18;
const GAP = 4;

/**
 * "⋯" button with a menu rendered at the document root (fixed position), so
 * table wrappers and scroll panels can't clip it. Flips upward when there is
 * no room below. Renders nothing when there are no items. `children` replaces the "⋯" with a visible label.
 * `busy`: an action started from this menu is running; the trigger shows a spinner in place of its icon (the menu still
 * opens, and the running item is marked busy itself).
 *
 * Keyboard: opening focuses the first enabled item; ArrowUp/ArrowDown (wrapping), Home and End move; Escape closes
 * the menu only — not a dialog behind it — and returns focus to the trigger; Tab closes it and moves on from the
 * trigger. Picking an item focuses the trigger first, so a dialog it opens returns focus there.
 */
export default function ActionMenu({
  label, items, children, className = 'btn-icon', busy = false,
}: { label: string; items: ActionItem[]; children?: ReactNode; className?: string; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = items.reduce((h, i) => h + ITEM_PX + (i.hint ? HINT_PX : 0), 8);
    const below = window.innerHeight - r.bottom;
    const top = below >= height + GAP ? r.bottom + GAP : Math.max(GAP, r.top - height - GAP);
    setPos({ top, right: Math.max(GAP, window.innerWidth - r.right) });
  };

  useLayoutEffect(() => {
    if (open) place();
    else setPos(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const enabledItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  // The menu renders only once it is positioned, so focus moves in after that.
  useEffect(() => {
    if (open && pos) enabledItems()[0]?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: globalThis.MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) close();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  if (items.length === 0) return null;

  const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys stay in the menu: a row behind it must not act on them, nor a dialog behind it close on Escape.
    e.stopPropagation();
    const buttons = enabledItems();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const moveTo = (n: number) => {
      e.preventDefault();
      buttons[n]?.focus({ preventScroll: true });
    };
    if (e.key === 'Escape') {
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      moveTo((i + 1) % buttons.length);
    } else if (e.key === 'ArrowUp') {
      moveTo(i <= 0 ? buttons.length - 1 : i - 1);
    } else if (e.key === 'Home') {
      moveTo(0);
    } else if (e.key === 'End') {
      moveTo(buttons.length - 1);
    } else if (e.key === 'Tab') {
      // Not prevented: the browser moves on from the trigger, so focus never stays behind in the closed menu.
      triggerRef.current?.focus();
      setOpen(false);
    }
  };

  const pick = (item: ActionItem) => {
    triggerRef.current?.focus();
    setOpen(false);
    item.onSelect();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={children ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy || undefined}
        // Focus stays here when no item can take it (all busy or disabled): Escape still closes just the menu.
        data-keep-escape={open || undefined}
        onClick={(e) => { stop(e); setOpen((v) => !v); }}
        onKeyDown={(e) => {
          stop(e);
          if (e.key === 'Escape' && open) setOpen(false);
        }}
      >
        {busy ? <Spinner size="xs" /> : null}
        {children ?? (busy ? null : <MoreHorizontal size={16} aria-hidden />)}
      </button>
      {open && pos && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onClick={stop}
          onKeyDown={onMenuKey}
          style={{ position: 'fixed', top: pos.top, right: pos.right }}
          className="z-[70] min-w-[11rem] rounded-xl border border-zinc-200 bg-white py-1 text-sm shadow-strong dark:border-zinc-700 dark:bg-zinc-900"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled || item.busy}
              aria-busy={item.busy || undefined}
              aria-label={item.hint ? item.label : undefined}
              aria-describedby={item.hint ? `${id}-hint-${i}` : undefined}
              className={`block w-full px-3 py-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400 enabled:hover:bg-zinc-100 enabled:focus:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100 dark:enabled:hover:bg-zinc-800 dark:enabled:focus:bg-zinc-800 ${item.danger ? 'text-red-700 dark:text-red-400' : ''}`}
              onClick={() => pick(item)}
            >
              {item.label}
              {item.busy && <Spinner size="xs" className="ml-2 align-[-2px]" />}
              {item.hint && <span id={`${id}-hint-${i}`} className="block text-xs text-muted">{item.hint}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
