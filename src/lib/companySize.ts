/** The sizes suggested in the company-size box. `value` is the text the server stores (the bands the scraper writes). */
export interface SizeChoice { value: string; label: string }

export const SIZE_CHOICES: SizeChoice[] = [
  { value: '2-10 employees', label: '2–10' },
  { value: '11-50 employees', label: '11–50' },
  { value: '51-200 employees', label: '51–200' },
  { value: '201-500 employees', label: '201–500' },
  { value: '501-1000 employees', label: '501–1,000' },
  { value: '1001-5000 employees', label: '1,001–5,000' },
  { value: '5001-10000 employees', label: '5,001–10,000' },
  { value: '10001+ employees', label: '10,001+' },
];

const NUM = '(\\d+k|\\d+\\.\\d+k|\\d+)';
const count = (token: string) => (token.endsWith('k') ? Math.floor(parseFloat(token) * 1000) : parseInt(token, 10));

/**
 * What a person typed, in the stored form (the same rules as the server's `normalize_size`): "11–50", "1,001 - 5,000",
 * "10,001+", "630", "~35–40", "5k+" → "11-50 employees", "1001-5000 employees", "10001+ employees", "630 employees",
 * "35-40 employees", "5000+ employees". null when there is no readable number or range.
 */
export function normalizeSize(text: string | null | undefined): string | null {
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
