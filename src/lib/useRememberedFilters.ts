import { useEffect, useRef } from 'react';

/**
 * Remembers a page's URL filters (`keys` of `values`) in this browser and puts them back when the page opens with
 * none of them set (a link without filters, the sidebar, another tab or day). The URL stays the source of truth:
 * a link that carries filters wins, and Clear (all keys back to `defaults`) is remembered as cleared.
 * Storage can be missing or blocked (private window): then nothing is remembered.
 */
export function useRememberedFilters<T extends Record<string, string>>(
  storageKey: string,
  keys: readonly (keyof T & string)[],
  values: T,
  defaults: T,
  patch: (p: Partial<T>) => void,
): void {
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      if (keys.every((k) => values[k] === defaults[k])) {
        const saved = read(storageKey);
        const restore: Partial<T> = {};
        for (const k of keys) {
          const v = saved?.[k];
          if (typeof v === 'string' && v !== defaults[k]) restore[k] = v as T[typeof k];
        }
        if (Object.keys(restore).length) {
          patch(restore); // the next run saves them
          return;
        }
      }
    }
    const out: Record<string, string> = {};
    for (const k of keys) out[k] = values[k];
    try {
      localStorage.setItem(storageKey, JSON.stringify(out));
    } catch {
      // storage blocked: filters just aren't remembered
    }
  }, [values]); // eslint-disable-line react-hooks/exhaustive-deps
}

function read(key: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
