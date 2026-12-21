import { describe, expect, it } from 'vitest';
import { BAND_SIZE, UNVERIFIED_SIZE, displaySize, exactSize, normalizeSize, sizeBandOf } from './companySize';

describe('size bands', () => {
  it('a band alone is saved as its range', () => {
    expect(BAND_SIZE).toEqual({ le1k: '1-1000 employees', '1k_5k': '1001-5000 employees', gt5k: '5001+ employees' });
  });

  it.each([
    ['35-70', 'le1k'], ['1000', 'le1k'], ['1,001–5,000', '1k_5k'], ['2,500', '1k_5k'], ['5001+', 'gt5k'], ['472,400', 'gt5k'],
    ['cannot verified', 'unverified'], ['', 'unknown'], [null, 'unknown'], ['about 300', 'unknown'],
  ])('%j is in the band %j (smallest headcount)', (text, band) => {
    expect(sizeBandOf(text)).toBe(band);
  });

  it.each([
    ['35-70 employees', '35-70'], ['10001+ employees', '10001+'], ['1-1000 employees', ''], ['5001+ employees', ''],
    ['Cannot be verified', ''], [null, ''], ['about 300', 'about 300'],
  ])('the exact size shown for %j is %j', (text, shown) => {
    expect(exactSize(text)).toBe(shown);
  });
});

describe('Cannot be verified', () => {
  it('is the text the server stores', () => {
    expect(UNVERIFIED_SIZE).toBe('Cannot be verified');
  });

  it.each([
    'Cannot be verified', 'cannot verified', 'Cannot be verfied', "can't be verified", 'can’t verify', 'can not verify',
    'Not verified', 'unverified', 'UNVERIFIABLE', '  cannot be verified. ',
  ])('reads %j as the mark', (typed) => {
    expect(normalizeSize(typed)).toBe(UNVERIFIED_SIZE);
    expect(displaySize(typed)).toBe(UNVERIFIED_SIZE);
  });

  it.each(['verified', 'cannot', 'be verified 50'])('still refuses %j', (typed) => {
    expect(normalizeSize(typed)).toBeNull();
  });
});

describe('normalizeSize (the same rules as the server)', () => {
  it.each([
    ['630', '630 employees'], ['51–200', '51-200 employees'], ['1,001 - 5,000', '1001-5000 employees'],
    ['10,001+', '10001+ employees'], ['~35–40', '35-40 employees'], ['5k+', '5000+ employees'],
    ['1.5k', '1500 employees'], ['200 Employees', '200 employees'], ['  11-50 employees ', '11-50 employees'],
  ])('%s becomes %s', (typed, stored) => {
    expect(normalizeSize(typed)).toBe(stored);
  });

  it.each(['', '  ', 'abc', 'about 300', '0', '500-100', '-', '12-', '1.5'])('%j cannot be read', (typed) => {
    expect(normalizeSize(typed)).toBeNull();
  });

  it('has nothing to read in null and undefined', () => {
    expect(normalizeSize(null)).toBeNull();
    expect(normalizeSize(undefined)).toBeNull();
  });
});

describe('displaySize', () => {
  it('shows a stored size in its clean form, and one it cannot read as it is', () => {
    expect(displaySize('51–200 employees')).toBe('51-200 employees');
    expect(displaySize('10,001+ employees')).toBe('10001+ employees');
    expect(displaySize('1,000-1,500 employees')).toBe('1000-1500 employees');
    expect(displaySize('about 300')).toBe('about 300');
  });

  it('is empty when there is no size', () => {
    expect(displaySize(null)).toBe('');
    expect(displaySize(undefined)).toBe('');
  });
});
