import { createElement } from 'react';
import toast, { type Toast } from 'react-hot-toast';
import { ApiError } from '../api/client';

const baseStyle = { fontSize: '0.875rem' };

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
    return toast.success(msg, { duration: 3500, style: baseStyle });
  },
  error(input: unknown, fallback = 'Something went wrong') {
    return toast.error(friendlyMessage(input, fallback), { duration: 5000, style: baseStyle });
  },
  info(msg: string) {
    return toast(msg, { duration: 3500, icon: 'i', style: baseStyle });
  },
  warn(msg: string) {
    return toast(msg, { duration: 4000, icon: '!', style: baseStyle });
  },
  /** A message with one action link (e.g. "Show manual jobs"); the action also dismisses the toast. */
  action(msg: string, label: string, onAction: () => void) {
    return toast((t) => createElement('span', { className: 'flex items-center gap-3' },
      createElement('span', null, msg),
      createElement('button', {
        type: 'button', className: 'font-semibold text-sky-700 underline dark:text-sky-400',
        onClick: () => { toast.dismiss(t.id); onAction(); },
      }, label)), { duration: 8000, style: baseStyle });
  },
  promise<T>(
    p: Promise<T>,
    msgs: { loading: string; success: string | ((value: T) => string); error: string | ((err: unknown) => string) },
  ) {
    return toast.promise(p, msgs, { style: baseStyle });
  },
  dismiss(t?: Toast | string) {
    return toast.dismiss(typeof t === 'string' ? t : t?.id);
  },
};
