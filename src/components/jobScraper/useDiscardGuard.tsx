import { useCallback, useRef, useState } from 'react';
import ConfirmDialog from '../ConfirmDialog';
import { useUnsavedGuard } from '../profiles/recordFields';

/**
 * A list with the Jobs JobPanel beside it: while the panel has unsaved edits (`onDirty`), `guard(fn)` and `patch` (the URL
 * filters) ask "Discard changes?" first; the page also warns on unload. Render `dialog`. `filtersKey` changes when a filter
 * change is cancelled: key the filter row with it so a debounced search box shows the URL's value again.
 */
export function useDiscardGuard<T>(rawPatch: (p: Partial<T>) => void) {
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);
  const [leaving, setLeaving] = useState<{ fn: () => void; filter?: boolean } | null>(null);
  const [filtersKey, setFiltersKey] = useState(0);
  const guard = (fn: () => void) => (dirtyRef.current ? setLeaving({ fn }) : fn());
  const patch = useCallback((p: Partial<T>) => (dirtyRef.current ? setLeaving({ fn: () => rawPatch(p), filter: true }) : rawPatch(p)), [rawPatch]);
  const onDirty = (d: boolean) => { dirtyRef.current = d; setDirty(d); };
  const dialog = (
    <ConfirmDialog open={!!leaving} title="Discard changes?" body="You have unsaved edits to the open job." confirmLabel="Discard" tone="default"
      onCancel={() => { if (leaving?.filter) setFiltersKey((k) => k + 1); setLeaving(null); }}
      onConfirm={() => { const l = leaving; setLeaving(null); onDirty(false); l?.fn(); }} />
  );
  return { guard, patch, onDirty, filtersKey, dialog };
}
