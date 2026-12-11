import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Per-key double-submit guard for row actions that may overlap (a download, a copy): `start(key, fn)` ignores a key
 * that is still running, and `pending` (the running keys) drives each button's busy state. Two rows can work at once;
 * the same button can't fire twice. `fn` is called synchronously, so a clipboard write keeps the click's activation.
 */
export function usePendingKeys() {
  const running = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = useCallback(async (key: string, fn: () => Promise<unknown>) => {
    if (running.current.has(key)) return;
    running.current.add(key);
    setPending(new Set(running.current));
    try {
      await fn();
    } finally {
      running.current.delete(key);
      if (mounted.current) setPending(new Set(running.current));
    }
  }, []);

  return { pending, start };
}
