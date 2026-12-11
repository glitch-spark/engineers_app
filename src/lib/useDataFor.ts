import { useRef } from 'react';

/** With SWR's `keepPreviousData`, `data` still holds the previous key's answer while (or after a failed) request for the
 *  new key. This says whether `data` really answers `key`: it remembers which key a data object arrived for (a new
 *  object under a new key is that key's answer; the same object under a new key is the kept one). Use it to show the
 *  error state for the asked week / person / filter instead of the old one's data under the new label.
 *  `key` is anything JSON-serialisable that names the request (the SWR key array works). */
export function useDataFor(key: unknown, data: unknown): boolean {
  const k = JSON.stringify(key);
  const seen = useRef<{ data: unknown; key: string } | null>(null);
  if (data === undefined) {
    seen.current = null;
    return true;
  }
  if (!seen.current || seen.current.data !== data) seen.current = { data, key: k };
  return seen.current.key === k;
}
