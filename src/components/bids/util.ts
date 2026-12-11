import { REJECT_REASONS, type BidReviewItem, type RejectReason } from '../../api/endpoints';
import { formatDateTime } from '../../lib/dates';

// Viewer-local time, in the app's one date format ("Dec 11, 2026, 9:57 AM").
export const fmtTime = (iso: string) => formatDateTime(iso);

/** "45s", "3m 20s", "1h 5m". */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** Tooltip of the "Not marked submitted" badge. */
export const NOT_SUBMITTED_TIP =
  'No screenshot was taken with Submit screenshot — the application may not have been submitted';

export const reasonLabel = (reason: RejectReason | null): string | null =>
  reason ? REJECT_REASONS.find((r) => r.value === reason)?.label ?? reason : null;

/** Oldest first (by first screenshot); ids break ties so the order is stable. */
export const byFirstAt = (a: BidReviewItem, b: BidReviewItem) =>
  Date.parse(a.firstAt) - Date.parse(b.firstAt) || a.id.localeCompare(b.id);

/** Keys must not fire while the user is typing or choosing in a form control. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

/** Another dialog than `self` (the review overlay, itself a modal dialog) is open: a Modal, a side panel or a popover
 *  dialog. Its keys are its own. One that is closing (inert while it animates out) doesn't count. */
export const dialogIsOpen = (self?: Element | null) =>
  Array.from(document.querySelectorAll('[role="dialog"]')).some(
    (d) => d !== self && !self?.contains(d) && !d.closest('[inert]'),
  );

/** Ready to approve without a look at the gaps: still pending, Submit captured, every upload confirmed. */
export const isComplete = (b: BidReviewItem) => b.status === 'pending' && !!b.submittedAt && b.missingUploads === 0;
