import type { SizeBand } from '../api/endpoints';

/** A band picked with no exact size is saved as its range (its smallest headcount keeps it in the band). */
export const BAND_SIZE: Record<'le1k' | '1k_5k' | 'gt5k', string> = {
  le1k: '1-1000 employees',
  '1k_5k': '1001-5000 employees',
  gt5k: '5001+ employees',
};

/** A person checked and found no size: stored as this text, with no headcount (the server's `UNVERIFIED`). */
export const UNVERIFIED_SIZE = 'Cannot be verified';
const UNVERIFIED_RE = /^(?:un(?:verified|verifiable)|(?:can ?not|can'?t|not)(?: be)? veri?f(?:y|ied|iable|ed))$/;

/** "Cannot be verified" and the ways people type it ("cannot verified", "can't verify", "unverified", "verfied"). */
function isUnverified(text: string): boolean {
  const words = text.toLowerCase().replace(/’/g, "'").replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean);
  return UNVERIFIED_RE.test(words.join(' '));
}

const NUM = '(\\d+k|\\d+\\.\\d+k|\\d+)';
const count = (token: string) => (token.endsWith('k') ? Math.floor(parseFloat(token) * 1000) : parseInt(token, 10));

/**
 * What a person typed, in the stored form (the same rules as the server's `normalize_size`): "11–50", "1,001 - 5,000",
 * "10,001+", "630", "~35–40", "5k+" → "11-50 employees", "1001-5000 employees", "10001+ employees", "630 employees",
 * "35-40 employees", "5000+ employees". null when there is no readable number or range.
 */
export function normalizeSize(text: string | null | undefined): string | null {
  if (isUnverified(text ?? '')) return UNVERIFIED_SIZE;
  const s = (text ?? '').toLowerCase().replace(/employees?/g, '').replace(/[–—]/g, '-').replace(/[\s,~]+/g, '');
  let m = s.match(new RegExp(`^${NUM}-${NUM}$`));
  if (m) {
    const lo = count(m[1]);
    const hi = count(m[2]);
    return lo > 0 && lo <= hi ? `${lo}-${hi} employees` : null;
  }
  m = s.match(new RegExp(`^${NUM}\\+$`));
  if (m) return count(m[1]) > 0 ? `${count(m[1])}+ employees` : null;
  m = s.match(new RegExp(`^${NUM}$`));
  if (m) return count(m[1]) > 0 ? `${count(m[1])} employees` : null;
  return null;
}

/** A stored size as the box shows it: in its clean form, or as it is when it cannot be read; '' when there is none. */
export function displaySize(text: string | null | undefined): string {
  return normalizeSize(text) ?? text ?? '';
}

/** The Size filter's band of a size text, by its smallest headcount (the server's `size_band`); 'unknown' when it has
 * none or cannot be read. */
export function sizeBandOf(text: string | null | undefined): SizeBand {
  const size = normalizeSize(text);
  if (size === UNVERIFIED_SIZE) return 'unverified';
  if (!size) return 'unknown';
  const low = parseInt(size, 10);
  return low <= 1000 ? 'le1k' : low <= 5000 ? '1k_5k' : 'gt5k';
}

/** The exact size the box shows for a stored size: its number or range, '' for a band saved alone, for Cannot be
 * verified and for none, and the text itself when it cannot be read. */
export function exactSize(text: string | null | undefined): string {
  const size = normalizeSize(text);
  if (size === UNVERIFIED_SIZE || !text) return '';
  if (!size) return text;
  return Object.values(BAND_SIZE).includes(size) ? '' : size.replace(/ employees$/, '');
}
