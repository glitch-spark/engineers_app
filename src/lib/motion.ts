import { useEffect, useRef, useState } from 'react';

/** How long a dialog / side panel takes to leave. Keep in step with `--modal-close-dur` / `--drawer-close-dur`
 *  in src/index.css. */
export const MODAL_CLOSE_MS = 150;
export const DRAWER_CLOSE_MS = 200;

/** True when the user asked the OS for less motion (false where `matchMedia` is missing, as in tests). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Spread on an overlay while it leaves: no clicks, no focus, hidden from assistive tech. (React 18 has no `inert`
 *  prop, so it is passed as a plain attribute; React 19 takes `inert` as a boolean.) */
export const inertWhile = (on: boolean) => (on ? ({ inert: '' } as Record<string, string>) : {});

/**
 * Enter/exit state for an overlay animated with the `is-open` / `is-closing` classes (`.modal-overlay`, `.t-modal`,
 * `.drawer`, `.drawer-overlay`).
 *
 * - `mounted`: render it. Stays true for `closeMs` after `open` turns false (0 ms under reduced motion), then the
 *   overlay unmounts on a timer — never on `transitionend`, which doesn't fire when nothing transitions.
 * - `phase`: the class to add — `is-open` from the frame after it opens (so the enter transition runs), `is-closing`
 *   while it leaves, `''` in between.
 * - `closing`: it is leaving (make it inert). Opening again while it leaves cancels the unmount.
 */
export function usePresence(open: boolean, closeMs: number) {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(frame);
    }
    setEntered(false);
    const timer = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : closeMs);
    return () => clearTimeout(timer);
  }, [open, closeMs]);

  const closing = !open && mounted;
  return {
    mounted: open || mounted,
    closing,
    phase: closing ? 'is-closing' : open && entered ? 'is-open' : '',
  };
}

/** `value` while `open`; once closed, the last value it had while open. An overlay that animates out renders this, so
 *  it leaves showing what it showed — the parent has often cleared that data already (`open={!!item}`). */
export function useLastOpenValue<T>(open: boolean, value: T): T {
  const last = useRef(value);
  if (open) last.current = value;
  return last.current;
}
