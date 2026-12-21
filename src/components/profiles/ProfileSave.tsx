import { type MutableRefObject, type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Save } from 'lucide-react';
import { friendlyMessage, notify } from '../../lib/notify';
import Button from '../Button';
import { useUnsavedGuard } from '../LeaveGuard';
import { useConfirmDialog } from '../useConfirmDialog';

/** One part of a page that is saved on its own request. `save` rejects when it fails; the bar tells the user. */
export type SaveSection = { label: string; dirty: boolean; error?: string | null; save: () => Promise<void>; discard: () => void };

type Entry = Pick<SaveSection, 'label' | 'dirty' | 'error'> & { latest: MutableRefObject<SaveSection> };
type SetEntry = (id: string, entry: Entry | null) => void;

const SaveContext = createContext<SetEntry | null>(null);

/** Puts a part of the page under the page's one save bar. Does nothing outside a `ProfileSaveProvider`. */
export function useSaveSection(id: string, section: SaveSection) {
  const set = useContext(SaveContext);
  const latest = useRef(section);
  useEffect(() => { latest.current = section; });
  const { label, dirty, error } = section;
  useEffect(() => set?.(id, { label, dirty, error, latest }), [set, id, label, dirty, error]);
  useEffect(() => () => set?.(id, null), [set, id]);
}

/** One save bar for everything edited inside it: names the unsaved parts, saves them one after another, and asks
 *  before they are discarded or the page is left. */
export function ProfileSaveProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  const busy = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const set = useMemo<SetEntry>(() => (id, entry) => setEntries((prev) => {
    const next = new Map(prev);
    if (entry) next.set(id, entry);
    else next.delete(id);
    return next;
  }), []);

  const unsaved = [...entries.values()].filter((e) => e.dirty);
  const invalid = unsaved.find((e) => e.error)?.error;
  const problem = invalid ?? (unsaved.length ? failed : null);
  useUnsavedGuard(unsaved.length > 0);

  /** The bar leaves with the button that had the focus (or that its dialog gives it back to): the page takes it. */
  const keepFocus = () => setTimeout(() => {
    const at = document.activeElement;
    if (!at || at === document.body || bar.current?.contains(at)) page.current?.focus({ preventScroll: true });
  }, 0);

  async function save() {
    if (busy.current || invalid) return;
    busy.current = true;
    setSaving(true);
    setFailed(null);
    const problems: string[] = [];
    for (const { label, latest } of unsaved) {
      try {
        await latest.current.save();
      } catch (err) {
        const what = `Couldn't save ${label.toLowerCase()}.`;
        problems.push(`${what} ${friendlyMessage(err, 'Try again.')}`);
      }
    }
    busy.current = false;
    setSaving(false);
    if (problems.length) setFailed(problems.join(' '));
    else {
      notify.success('Changes saved');
      keepFocus();
    }
  }

  async function discard() {
    const ok = await confirm({
      title: 'Discard your changes?',
      body: `This puts back what was saved: ${unsaved.map((e) => e.label.toLowerCase()).join(', ')}.`,
      confirmLabel: 'Discard changes',
      fallbackFocus: page,
    });
    if (!ok) return;
    setFailed(null);
    for (const { latest } of unsaved) latest.current.discard();
    keepFocus();
  }

  return (
    <SaveContext.Provider value={set}>
      <div ref={page} tabIndex={-1} className="outline-none">
        {children}
        {/* Always there, so a screen reader hears the text when it appears. */}
        <div ref={bar} className={unsaved.length ? 'panel sticky bottom-3 z-20 mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 shadow-lg' : 'sr-only'}>
          <div className="min-w-0 flex-1 basis-28 text-sm">
            <p role="status" className="break-words text-body">{unsaved.length > 0 && `Unsaved: ${unsaved.map((e) => e.label).join(', ')}`}</p>
            {problem && <p role="alert" className="break-words text-xs text-red-700 dark:text-red-400">{problem}</p>}
          </div>
          {unsaved.length > 0 && (
            <div className="ml-auto flex shrink-0 gap-2">
              <Button variant="outline" size="sm" disabled={saving} onClick={() => void discard()}>Discard</Button>
              <Button size="sm" busy={saving} busyLabel="Saving…" disabled={!!invalid} onClick={() => void save()} icon={<Save className="h-3.5 w-3.5" aria-hidden />}>
                Save changes
              </Button>
            </div>
          )}
        </div>
      </div>
      {confirmDialog}
    </SaveContext.Provider>
  );
}
