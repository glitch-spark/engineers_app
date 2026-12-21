import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { useConfirmDialog } from './useConfirmDialog';

/** `query`: also ask about query-string changes; undefined: nothing unsaved. */
type Register = (id: string, query: boolean | undefined) => void;

/** Navigation state for a move that follows a successful save (or delete): the form may still count as unsaved for a moment. */
export const SAVED = { saved: true };

const LeaveGuardContext = createContext<Register | null>(null);

/**
 * One app-wide guard for unsaved work. Every `useUnsavedGuard(dirty)` registers here; while any of them is dirty, an
 * in-app navigation to another page (a different pathname) stops and asks "Leave without saving?", and closing or
 * reloading the tab gets the browser's own warning. Query-string changes (filters, tabs, panels) are not blocked, and
 * pages guard those themselves where they discard work, unless the guard asks for it with `{ query: true }`: then every
 * change of the query stops and asks too, Back and Forward included. A move with the state `SAVED` passes.
 *
 * React Router allows one active blocker, so it lives here, once. Outside a data router (unit tests with
 * `MemoryRouter`) only the `beforeunload` half runs.
 */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const register = useCallback<Register>((id, query) => {
    setUnsaved((prev) => {
      if (prev.get(id) === query) return prev;
      const next = new Map(prev);
      if (query === undefined) next.delete(id);
      else next.set(id, query);
      return next;
    });
  }, []);
  const inDataRouter = useContext(UNSAFE_DataRouterContext) != null;
  return (
    <LeaveGuardContext.Provider value={register}>
      {children}
      {inDataRouter && <RouteBlocker active={unsaved.size > 0} query={[...unsaved.values()].includes(true)} />}
    </LeaveGuardContext.Provider>
  );
}

function RouteBlocker({ active, query }: { active: boolean; query: boolean }) {
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    // Going back to an entry that once followed a save is a new move: it asks.
    if (historyAction !== 'POP' && nextLocation.state?.saved) return false;
    if (currentLocation.pathname !== nextLocation.pathname) return active;
    return query && currentLocation.search !== nextLocation.search;
  });
  const [confirm, dialog, dismiss] = useConfirmDialog();
  const asking = useRef(false);
  const askedForQuery = useRef(false); // the open question is about a page that guards its query
  const latest = useRef(blocker);
  latest.current = blocker;

  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    askedForQuery.current = query;
    void confirm({
      title: 'Leave without saving?',
      body: 'Your unsaved changes on this page will be lost.',
      confirmLabel: 'Discard changes',
      tone: 'danger',
    }).then((leave) => {
      asking.current = false;
      const waiting = latest.current; // a later Back press, or none any more
      if (waiting.state !== 'blocked') return;
      if (leave) waiting.proceed();
      else waiting.reset();
    });
  }, [blocker, confirm, query]);

  // Nothing is left to ask: another move went through while the question was open (a save that closed its form), or the
  // work was saved behind it. Closing answers "Cancel": the waiting move is dropped, and passes when made again.
  useEffect(() => {
    if (asking.current && (blocker.state !== 'blocked' || (!active && askedForQuery.current))) dismiss();
  }, [blocker, active, dismiss]);

  // The work was saved (or discarded) while a move waited and no question was open: the move is dropped too.
  useEffect(() => {
    if (blocker.state === 'blocked' && !active && !asking.current) blocker.reset();
  }, [blocker, active]);

  return dialog;
}

/**
 * Warn before unsaved work is lost: the tab's close/reload (`beforeunload`) and, under `LeaveGuardProvider`, any
 * in-app navigation to another page; with `query`, also any change of this page's query string.
 */
export function useUnsavedGuard(dirty: boolean, { query = false }: { query?: boolean } = {}) {
  const register = useContext(LeaveGuardContext);
  const id = useId();

  useEffect(() => {
    if (!register) return;
    register(id, dirty ? query : undefined);
    return () => register(id, undefined);
  }, [register, id, dirty, query]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}
