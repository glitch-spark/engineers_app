import { useCallback, useEffect, useRef, useState } from 'react';
import { notify } from './notify';

export interface AsyncActionOptions<R> {
  /** Success toast: fixed text or built from the result. Omit for no toast. */
  success?: string | ((result: R) => string);
  /** Fallback toast text when the error has no message of its own. `false` = no toast (the caller shows it). */
  error?: string | false;
  onSuccess?: (result: R) => void;
  onError?: (error: unknown) => void;
}

/**
 * Wraps an async handler for a button or form: `pending` drives the busy state, a second call while one is running
 * is ignored (no double submit), failures are reported through `notify.error`. `run` resolves to the result, or to
 * `undefined` when the call failed or was ignored — use `onSuccess` for follow-ups such as closing a dialog.
 */
export function useAsyncAction<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  options: AsyncActionOptions<R> = {},
): { run: (...args: A) => Promise<R | undefined>; pending: boolean } {
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  const fnRef = useRef(fn);
  const optsRef = useRef(options);
  fnRef.current = fn;
  optsRef.current = options;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setPending(true);
    try {
      const result = await fnRef.current(...args);
      const { success, onSuccess } = optsRef.current;
      if (success) notify.success(typeof success === 'function' ? success(result) : success);
      onSuccess?.(result);
      return result;
    } catch (err) {
      const { error, onError } = optsRef.current;
      if (error !== false) notify.error(err, error ?? 'Something went wrong');
      onError?.(err);
      return undefined;
    } finally {
      running.current = false;
      if (mounted.current) setPending(false);
    }
  }, []);

  return { run, pending };
}
