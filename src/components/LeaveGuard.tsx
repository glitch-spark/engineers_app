import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { useConfirmDialog } from './useConfirmDialog';

type Register = (id: string, dirty: boolean) => void;

const LeaveGuardContext = createContext<Register | null>(null);

/**
 * One app-wide guard for unsaved work. Every `useUnsavedGuard(dirty)` registers here; while any of them is dirty, an
 * in-app navigation to another page (a different pathname) stops and asks "Leave without saving?", and closing or
 * reloading the tab gets the browser's own warning. Query-string changes (filters, tabs, panels) are not blocked:
 * pages guard those themselves where they discard work.
 *
 * React Router allows one active blocker, so it lives here, once. Outside a data router (unit tests with
 * `MemoryRouter`) only the `beforeunload` half runs.
 */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const [dirtyIds, setDirtyIds] = useState<ReadonlySet<string>>(() => new Set());
  const register = useCallback<Register>((id, dirty) => {
    setDirtyIds((prev) => {
      if (prev.has(id) === dirty) return prev;
      const next = new Set(prev);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const inDataRouter = useContext(UNSAFE_DataRouterContext) != null;
  return (
    <LeaveGuardContext.Provider value={register}>
      {children}
      {inDataRouter && <RouteBlocker active={dirtyIds.size > 0} />}
    </LeaveGuardContext.Provider>
  );
}

function RouteBlocker({ active }: { active: boolean }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => active && currentLocation.pathname !== nextLocation.pathname,
  );
  const [confirm, dialog] = useConfirmDialog();
  const asking = useRef(false);

  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void confirm({
      title: 'Leave without saving?',
      body: 'Your unsaved changes on this page will be lost.',
      confirmLabel: 'Discard changes',
      tone: 'danger',
    }).then((leave) => {
      asking.current = false;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, confirm]);

  // The work was saved (or discarded) while a navigation waited: let it through.
  useEffect(() => {
    if (blocker.state === 'blocked' && !active && !asking.current) blocker.reset();
  }, [blocker, active]);

  return dialog;
}

/**
 * Warn before unsaved work is lost: the tab's close/reload (`beforeunload`) and, under `LeaveGuardProvider`, any
 * in-app navigation to another page.
 */
export function useUnsavedGuard(dirty: boolean) {
  const register = useContext(LeaveGuardContext);
  const id = useId();

  useEffect(() => {
    if (!register) return;
    register(id, dirty);
    return () => register(id, false);
  }, [register, id, dirty]);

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
