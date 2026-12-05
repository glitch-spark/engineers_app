import { describe, expect, it } from 'vitest';
import {
  OFFER_STATUSES, checkOfferFile, formatSalary, offerListParams, parseOfferFilters,
} from './offerFilters';

describe('formatSalary', () => {
  it('formats yearly and hourly amounts', () => {
    expect(formatSalary(120000, 'USD', 'yearly')).toBe('$120,000 / yr');
    expect(formatSalary(85, 'USD', 'hourly')).toBe('$85 / hr');
  });
  it('shows cents only when there are some', () => {
    expect(formatSalary(45.5, 'USD', 'hourly')).toBe('$45.50 / hr');
  });
  it('shows a dash without an amount', () => {
    expect(formatSalary(null, 'USD', 'yearly')).toBe('—');
  });
  it('falls back for an unknown currency code', () => {
    expect(formatSalary(100, 'ZZ', 'yearly')).toContain('100');
  });
});

describe('parseOfferFilters', () => {
  it('reads status, profile and user', () => {
    expect(parseOfferFilters(new URLSearchParams('status=accepted&profile=p1&user=u1'))).toEqual({
      status: 'accepted', profile: 'p1', user: 'u1',
    });
  });
  it('drops an unknown status', () => {
    expect(parseOfferFilters(new URLSearchParams('status=bogus')).status).toBe('');
  });
  it('defaults to empty', () => {
    expect(parseOfferFilters(new URLSearchParams(''))).toEqual({ status: '', profile: '', user: '' });
  });
  it('lists the four statuses', () => {
    expect(OFFER_STATUSES.map((s) => s.value)).toEqual(['received', 'accepted', 'declined', 'expired']);
  });
});

describe('offerListParams', () => {
  const f = { status: 'accepted' as const, profile: 'p', user: 'u' };
  it('sends user only for an admin', () => {
    expect(offerListParams(f, true)).toEqual({ status: 'accepted', accountId: 'p', userId: 'u' });
    expect(offerListParams(f, false)).toEqual({ status: 'accepted', accountId: 'p' });
  });
  it('omits empty filters', () => {
    expect(offerListParams({ status: '', profile: '', user: '' }, true)).toEqual({});
  });
});

describe('checkOfferFile', () => {
  const file = (name: string, size = 10) => ({ name, size });
  it('accepts allowed types', () => {
    expect(checkOfferFile(file('offer.PDF'))).toBeNull();
    expect(checkOfferFile(file('a.docx'))).toBeNull();
  });
  it('rejects other types', () => {
    expect(checkOfferFile(file('a.exe'))).toMatch(/PDF/);
    expect(checkOfferFile(file('noext'))).not.toBeNull();
  });
  it('rejects files over 20 MB', () => {
    expect(checkOfferFile(file('a.pdf', 20 * 1024 * 1024 + 1))).toMatch(/20 MB/);
    expect(checkOfferFile(file('a.pdf', 20 * 1024 * 1024))).toBeNull();
  });
});
