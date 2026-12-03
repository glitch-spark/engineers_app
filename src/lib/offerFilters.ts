/** Offers page: URL filters, list request, salary text and the document checks. Pure, no React. */
import type { OfferStatus } from '../api/endpoints';

export const OFFER_STATUSES: { value: OfferStatus; label: string }[] = [
  { value: 'received', label: 'Received' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
  { value: 'expired', label: 'Expired' },
];

export const OFFER_STATUS_BADGE: Record<OfferStatus, string> = {
  received: 'badge-info',
  accepted: 'badge-success',
  declined: 'badge-danger',
  expired: 'badge-neutral',
};

export type OfferFilters = { status: OfferStatus | ''; profile: string; user: string };

/** Every URL key the page owns (all strings). */
export const OFFER_URL_DEFAULTS = { status: '', profile: '', user: '' };

export function parseOfferFilters(search: URLSearchParams): OfferFilters {
  const status = search.get('status') ?? '';
  return {
    status: OFFER_STATUSES.some((s) => s.value === status) ? (status as OfferStatus) : '',
    profile: search.get('profile') ?? '',
    user: search.get('user') ?? '',
  };
}

/** `GET /offers` params; `userId` is admin-only on the server (403 otherwise), so it is never sent for others. */
export function offerListParams(f: OfferFilters, isAdmin: boolean) {
  return {
    ...(f.status ? { status: f.status } : {}),
    ...(f.profile ? { accountId: f.profile } : {}),
    ...(isAdmin && f.user ? { userId: f.user } : {}),
  };
}

/** "$120,000 / yr", "$45.50 / hr"; "—" when there is no amount. */
export function formatSalary(amount: number | null | undefined, currency: string, period: 'hourly' | 'yearly'): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  const digits = Number.isInteger(amount) ? 0 : 2;
  let text: string;
  try {
    text = new Intl.NumberFormat('en-US', {
      style: 'currency', currency: currency || 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    text = `${currency} ${amount.toLocaleString('en-US')}`;
  }
  return `${text} / ${period === 'hourly' ? 'hr' : 'yr'}`;
}

export const OFFER_DOC_EXTENSIONS = ['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp', 'txt'];
export const OFFER_DOC_MAX_BYTES = 20 * 1024 * 1024;

/** An error message for a file the server would refuse, or null. */
export function checkOfferFile(file: { name: string; size: number }): string | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (!OFFER_DOC_EXTENSIONS.includes(ext)) return 'Use a PDF, Word, image (PNG, JPG, WebP) or text file.';
  if (file.size > OFFER_DOC_MAX_BYTES) return 'Each document must be 20 MB or smaller.';
  return null;
}
