import { useCallback, useRef, useState, type MouseEvent } from 'react';
import ConfirmDialog from '../ConfirmDialog';
import { useUnsavedGuard } from '../profiles/recordFields';

/**
 * A page with the Jobs JobPanel on it: while the panel has unsaved edits (`onDirty`), `guard(fn)` asks "Discard changes?"
 * before running `fn`; the page also warns on unload. The page owns it (so its own tabs and links can be guarded too) and
 * renders `dialog`. `guard(fn, true)` marks a filter change: Cancel then bumps `filtersKey`, so a filter row keyed with it
 * shows the URL's value again (a debounced search box). `link` guards a router `<Link>` click (a new-tab click is let through).
 */
export function useDiscardGuard() {
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  const [leaving, setLeaving] = useState<{ fn: () => void; filter?: boolean } | null>(null);
  const [filtersKey, setFiltersKey] = useState(0);
  const guard = useCallback((fn: () => void, filter = false) => (dirtyRef.current ? setLeaving({ fn, filter }) : fn()), []);
  const onDirty = useCallback((d: boolean) => { dirtyRef.current = d; setDirty(d); }, []);
  const link = (go: () => void) => (e: MouseEvent) => {
    if (!dirtyRef.current || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setLeaving({ fn: go });
  };
  const dialog = (
    <ConfirmDialog open={!!leaving} title="Discard changes?" body="You have unsaved edits to the open job." confirmLabel="Discard" tone="default"
      onCancel={() => { if (leaving?.filter) setFiltersKey((k) => k + 1); setLeaving(null); }}
      onConfirm={() => { const l = leaving; setLeaving(null); onDirty(false); l?.fn(); }} />
  );
  return { guard, onDirty, link, filtersKey, dialog };
}

export type DiscardGuard = ReturnType<typeof useDiscardGuard>;
