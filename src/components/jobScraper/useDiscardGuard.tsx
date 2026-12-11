import { useCallback, useRef, useState, type MouseEvent } from 'react';
import { useConfirmDialog } from '../useConfirmDialog';
import { useUnsavedGuard } from '../profiles/recordFields';

/**
 * A page with the Jobs JobPanel on it: while the panel has unsaved edits (`onDirty`), `guard(fn)` asks "Discard changes?"
 * (the app's confirm dialog, Cancel focused first) before running `fn`; the page also warns on unload. The page owns it
 * (so its own tabs and links can be guarded too) and renders `dialog`. `guard(fn, true)` marks a filter change: Cancel
 * then bumps `filtersKey`, so a filter row keyed with it shows the URL's value again (a debounced search box). `link`
 * guards a router `<Link>` click (a new-tab click is let through).
 */
export function useDiscardGuard() {
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  const [filtersKey, setFiltersKey] = useState(0);
  const [confirm, dialog] = useConfirmDialog();
  const onDirty = useCallback((d: boolean) => { dirtyRef.current = d; setDirty(d); }, []);
  const ask = useCallback(async (fn: () => void, filter = false) => {
    const discard = await confirm({
      title: 'Discard changes?',
      body: 'You have unsaved edits to the open job.',
      confirmLabel: 'Discard',
      tone: 'danger',
    });
    if (!discard) {
      if (filter) setFiltersKey((k) => k + 1);
      return;
    }
    onDirty(false);
    fn();
  }, [confirm, onDirty]);
  const guard = useCallback((fn: () => void, filter = false) => {
    if (dirtyRef.current) void ask(fn, filter);
    else fn();
  }, [ask]);
  const link = (go: () => void) => (e: MouseEvent) => {
    if (!dirtyRef.current || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    void ask(go);
  };
  return { guard, onDirty, link, filtersKey, dialog };
}

export type DiscardGuard = ReturnType<typeof useDiscardGuard>;
