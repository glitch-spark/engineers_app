// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { isValidElement, type ReactElement } from 'react';
import type { Toast } from 'react-hot-toast';
import { AlertTriangle, Info } from 'lucide-react';
import { ApiError } from '../api/client';
import { friendlyMessage, notify } from './notify';

type ToastOpts = { icon?: unknown; duration?: number; style?: unknown };
const toast = vi.hoisted(() =>
  Object.assign(vi.fn<(message: unknown, opts?: ToastOpts) => string>(() => 'toast-id'), {
    success: vi.fn(),
    error: vi.fn(),
    promise: vi.fn(),
    dismiss: vi.fn(),
  }),
);
vi.mock('react-hot-toast', () => ({ default: toast }));

const SERVER = 'The server had a problem. Try again in a moment.';
const NETWORK = "Can't reach the server. Check your connection and try again.";

describe('friendlyMessage', () => {
  it('turns bare status codes and generic server text into a sentence', () => {
    expect(friendlyMessage(new ApiError(500, null), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(502, null, 'Bad Gateway'), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(500, null, 'Internal Server Error'), 'x')).toBe(SERVER);
    expect(friendlyMessage(new ApiError(404, null, 'not found'), 'x')).toBe('It may have been deleted.');
    expect(friendlyMessage(new ApiError(403, null, 'Forbidden'), 'x')).toBe("You don't have access to this.");
  });

  it('keeps a human message from the server', () => {
    expect(friendlyMessage(new ApiError(400, null, 'Name is required'), 'x')).toBe('Name is required');
    expect(friendlyMessage(new ApiError(503, null, 'Bid storage is not set up yet'), 'x')).toBe('Bid storage is not set up yet');
    expect(friendlyMessage(new ApiError(408, null, 'Request timed out after 30s'), 'x')).toBe('Request timed out after 30s');
  });

  it('recognises a network failure but not other type errors', () => {
    expect(friendlyMessage(new TypeError('Failed to fetch'), 'x')).toBe(NETWORK);
    expect(friendlyMessage(new TypeError('NetworkError when attempting to fetch resource.'), 'x')).toBe(NETWORK);
    expect(friendlyMessage(new TypeError("Cannot read properties of undefined (reading 'id')"), 'Fallback')).toBe('Fallback');
  });

  it('falls back for empty input and uses plain strings and errors as they are', () => {
    expect(friendlyMessage(undefined, 'Fallback')).toBe('Fallback');
    expect(friendlyMessage('Saved twice', 'x')).toBe('Saved twice');
    expect(friendlyMessage('HTTP 500', 'Fallback')).toBe('Fallback');
    expect(friendlyMessage(new Error('Pick a profile first'), 'x')).toBe('Pick a profile first');
  });
});

describe('notify', () => {
  beforeEach(() => {
    toast.mockClear();
    toast.dismiss.mockClear();
  });
  afterEach(cleanup);

  it('info and warn show lucide icons, not "i" / "!" glyphs', () => {
    notify.info('Draft saved');
    notify.warn('Two profiles share this email');
    const [infoMessage, infoOpts] = toast.mock.calls[0];
    const [, warnOpts] = toast.mock.calls[1];
    expect(infoMessage).toBe('Draft saved');
    const infoIcon = infoOpts?.icon;
    const warnIcon = warnOpts?.icon;
    expect(isValidElement(infoIcon) && infoIcon.type).toBe(Info);
    expect(isValidElement(warnIcon) && warnIcon.type).toBe(AlertTriangle);
    expect(infoOpts?.style).toBeUndefined();
  });

  it('the action toast stays until it is used or dismissed, and its buttons are keyboard reachable', () => {
    const onAction = vi.fn();
    notify.action('Added 12 jobs', 'Show manual jobs', onAction);
    const [message, opts] = toast.mock.calls[0];
    expect(opts?.duration).toBe(Infinity);
    render((message as (t: Toast) => ReactElement)({ id: 't1' } as Toast));
    expect(screen.getByText('Added 12 jobs')).toBeTruthy();

    const action = screen.getByRole('button', { name: 'Show manual jobs' });
    action.focus();
    expect(document.activeElement).toBe(action);
    fireEvent.click(action);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(toast.dismiss).toHaveBeenCalledWith('t1');

    const dismiss = screen.getByRole('button', { name: 'Dismiss' });
    dismiss.focus();
    expect(document.activeElement).toBe(dismiss);
    fireEvent.click(dismiss);
    expect(toast.dismiss).toHaveBeenCalledTimes(2);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('action takes an optional duration and id', () => {
    notify.action('Approved', 'Undo', vi.fn(), { duration: 6000, id: 'bid-1' });
    const opts = toast.mock.calls[0][1] as ToastOpts & { id?: string };
    expect(opts.duration).toBe(6000);
    expect(opts.id).toBe('bid-1');
  });

  it('link shows a new-tab link that dismisses the toast, and no link for an unsafe address', () => {
    notify.link('Wrote 3 jobs', 'Open sheet', 'https://docs.google.com/spreadsheets/d/x');
    const [message, opts] = toast.mock.calls[0];
    expect(opts?.duration).toBe(Infinity);
    render((message as (t: Toast) => ReactElement)({ id: 't2' } as Toast));
    const a = screen.getByRole('link', { name: 'Open sheet' });
    expect(a.getAttribute('href')).toBe('https://docs.google.com/spreadsheets/d/x');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    fireEvent.click(a);
    expect(toast.dismiss).toHaveBeenCalledWith('t2');
    cleanup();

    notify.link('Wrote 3 jobs', 'Open sheet', 'javascript:alert(1)');
    render((toast.mock.calls[1][0] as (t: Toast) => ReactElement)({ id: 't3' } as Toast));
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Wrote 3 jobs')).toBeTruthy();
  });
});
