import { createElement } from 'react';
import toast, { type Toast } from 'react-hot-toast';
import { AlertTriangle, Info, X } from 'lucide-react';
import { ApiError } from '../api/client';
import { safeHref } from './safeHref';

// Toast size, colours and font come from the <Toaster> options in App.tsx; 20 px matches its success/error icons.
const INFO_ICON = createElement(Info, {
  size: 20,
  className: 'shrink-0 text-sky-600 dark:text-sky-400',
  'aria-hidden': true,
});
const WARN_ICON = createElement(AlertTriangle, {
  size: 20,
  className: 'shrink-0 text-amber-700 dark:text-amber-300',
  'aria-hidden': true,
});

export interface ToastOptions {
  /** Milliseconds before the toast goes away (default: it stays until used or dismissed). */
  duration?: number;
  /** Lets the caller dismiss or replace this toast later with `notify.dismiss(id)`. */
  id?: string;
}

const ACTION_CLASS =
  'shrink-0 rounded font-semibold text-sky-700 underline underline-offset-2 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300';

function dismissButton(t: Toast) {
  return createElement(
    'button',
    {
      type: 'button',
      className: 'btn-icon -my-1 -mr-1 shrink-0',
      'aria-label': 'Dismiss',
      title: 'Dismiss',
      onClick: () => toast.dismiss(t.id),
    },
    createElement(X, { className: 'h-4 w-4', 'aria-hidden': true }),
  );
}

/** Human-readable message for an unknown error — use it for inline (non-toast) error text too. */
export function messageOf(input: unknown, fallback: string): string {
  if (!input) return fallback;
  if (typeof input === 'string') return input;
  if (input instanceof ApiError) return input.message;
  if (input instanceof Error) return input.message;
  return fallback;
}

/** Server text that says nothing to a person ("HTTP 500", "Not Found"): replaced by a sentence. */
const GENERIC = /^(HTTP \d+|internal server error|bad gateway|service unavailable|gateway time-?out|not found|forbidden|unauthorized|bad request|unprocessable (entity|content))\.?$/i;
const NETWORK = /failed to fetch|networkerror|load failed|network request failed/i;

/**
 * A message a person can act on, for toasts and inline errors: keeps a human message from the server, turns bare
 * status codes and network failures into a sentence, and never shows "HTTP 500".
 */
export function friendlyMessage(input: unknown, fallback: string): string {
  if (!input) return fallback;
  if (typeof input === 'string') return GENERIC.test(input.trim()) ? fallback : input;
  if (input instanceof ApiError) {
    const own = input.message.trim();
    if (own && !GENERIC.test(own)) return own;
    if (input.status >= 500) return 'The server had a problem. Try again in a moment.';
    if (input.status === 401) return 'Your session has expired. Sign in again.';
    if (input.status === 403) return "You don't have access to this.";
    if (input.status === 404) return 'It may have been deleted.';
    return fallback;
  }
  if (input instanceof TypeError && NETWORK.test(input.message)) {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (input instanceof Error && !(input instanceof TypeError)) {
    return input.message && !GENERIC.test(input.message.trim()) ? input.message : fallback;
  }
  return fallback;
}

export const notify = {
  success(msg: string) {
    return toast.success(msg, { duration: 3500 });
  },
  error(input: unknown, fallback = 'Something went wrong') {
    return toast.error(friendlyMessage(input, fallback), { duration: 5000 });
  },
  info(msg: string) {
    return toast(msg, { duration: 3500, icon: INFO_ICON });
  },
  warn(msg: string) {
    return toast(msg, { duration: 4000, icon: WARN_ICON });
  },
  /**
   * A message with one action (e.g. "Show manual jobs"); the action also dismisses the toast. It stays until it is
   * used or dismissed (no time limit, WCAG 2.2.1), so keyboard users can reach its buttons with Tab whenever they get
   * there instead of racing a timer. `opts.duration` sets a time limit for a toast whose action is only a shortcut
   * (e.g. an Undo that is also on the keyboard); `opts.id` lets the caller dismiss or replace it later.
   */
  action(msg: string, label: string, onAction: () => void, opts: ToastOptions = {}) {
    return toast(
      (t: Toast) =>
        createElement(
          'span',
          { className: 'flex items-center gap-3' },
          createElement('span', null, msg),
          createElement(
            'button',
            {
              type: 'button',
              className: ACTION_CLASS,
              onClick: () => {
                toast.dismiss(t.id);
                onAction();
              },
            },
            label,
          ),
          dismissButton(t),
        ),
      { duration: opts.duration ?? Infinity, ...(opts.id ? { id: opts.id } : {}) },
    );
  },
  /**
   * A message with one link that opens in a new tab (e.g. "Open sheet"). An unsafe or empty `href` shows the message
   * alone. Same lifetime rules as `action`; following the link dismisses the toast.
   */
  link(msg: string, label: string, href: string | null | undefined, opts: ToastOptions = {}) {
    const safe = safeHref(href);
    return toast(
      (t: Toast) =>
        createElement(
          'span',
          { className: 'flex items-center gap-3' },
          createElement('span', null, msg),
          safe
            ? createElement(
                'a',
                {
                  href: safe,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  className: ACTION_CLASS,
                  onClick: () => toast.dismiss(t.id),
                },
                label,
              )
            : null,
          dismissButton(t),
        ),
      { duration: opts.duration ?? Infinity, ...(opts.id ? { id: opts.id } : {}) },
    );
  },
  promise<T>(
    p: Promise<T>,
    msgs: { loading: string; success: string | ((value: T) => string); error: string | ((err: unknown) => string) },
  ) {
    return toast.promise(p, msgs);
  },
  dismiss(t?: Toast | string) {
    return toast.dismiss(typeof t === 'string' ? t : t?.id);
  },
};
