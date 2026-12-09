import { useState, type MouseEvent, type ReactNode } from 'react';
import ConfirmDialog from '../ConfirmDialog';
import { notify } from '../../lib/notify';
import { safeHref } from '../../lib/safeHref';
import { SKIP_SM } from '../jobScraper/reviewFacts';

/** Above this many postings, "Open N postings" asks first. */
export const OPEN_CONFIRM_OVER = 20;
const stop = (e: MouseEvent) => e.stopPropagation(); // a link click must not also open the side panel

/**
 * A job's title: a real link to the posting (new tab; Ctrl/⌘/middle-click work), plus a muted ↗ link shown on row
 * hover or focus. The row must have the `group` class. No usable URL: plain text.
 */
export function JobTitle({ url, label, ariaLabel }: { url?: string | null; label: ReactNode; ariaLabel?: string }) {
  const href = safeHref(url);
  if (!href) return <span className="font-semibold text-strong">{label}</span>;
  return (
    <>
      <a href={href} target="_blank" rel="noopener noreferrer" aria-label={ariaLabel} onClick={stop}
        className="font-semibold text-strong visited:text-violet-600 hover:underline dark:visited:text-violet-400">{label}</a>
      <a href={href} target="_blank" rel="noopener noreferrer" aria-label="Open posting in a new tab" tabIndex={-1} onClick={stop}
        className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded text-[13px] text-muted opacity-0 hover:bg-zinc-200 hover:text-strong focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 dark:hover:bg-zinc-700">
        <span aria-hidden>↗</span>
      </a>
    </>
  );
}

/**
 * The bar's first action, "Open N postings ↗" (outline: the bar's workflow action stays the one solid primary) (+ its confirm dialog). Opens each selected URL in the click itself,
 * so browsers treat the tabs as user-initiated; says so when the pop-up blocker stopped some.
 */
export function OpenPostingsButton({ urls }: { urls: (string | null | undefined)[] }) {
  const [ask, setAsk] = useState<{ list: string[]; skipped: number } | null>(null);
  const valid = urls.flatMap((u) => safeHref(u) ?? []);
  const list = [...new Set(valid)]; // what will open: usable, distinct links
  const skipped = urls.length - valid.length;

  function openAll(l: string[], sk: number) {
    // No 'noopener' feature: it makes window.open return null, which would look like a blocked pop-up. Detach manually.
    const opened = l.filter((u) => { const w = window.open(u, '_blank'); if (w) w.opener = null; return !!w; }).length;
    const note = sk ? ` ${sk} had no link and ${sk === 1 ? 'was' : 'were'} skipped.` : '';
    if (opened < l.length) notify.warn(`Opened ${opened} of ${l.length}. Your browser blocked the rest. Allow pop-ups for this site (icon in the address bar), then try again.${note}`);
    else if (sk) notify.info(`Opened ${opened}.${note}`);
  }

  return (
    <>
      <button type="button" className={SKIP_SM} disabled={!list.length} title={list.length ? undefined : 'None of the selected jobs has a link'} onClick={() => (list.length > OPEN_CONFIRM_OVER ? setAsk({ list, skipped }) : openAll(list, skipped))}>
        Open {list.length} posting{list.length === 1 ? '' : 's'} ↗
      </button>
      <ConfirmDialog open={!!ask} tone="default" title={`Open ${ask?.list.length ?? 0} postings?`} body={`That's ${ask?.list.length ?? 0} new browser tabs.`}
        confirmLabel={`Open ${ask?.list.length ?? 0}`} onCancel={() => setAsk(null)}
        onConfirm={() => { const a = ask; setAsk(null); if (a) openAll(a.list, a.skipped); }} />
    </>
  );
}
