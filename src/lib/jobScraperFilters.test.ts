import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE } from '../components/Pagination';
import {
  DAY_URL_DEFAULTS,
  JOB_SCRAPER_URL_DEFAULTS,
  dayCanClear,
  dayJobsParams,
  daySource,
  teamDay,
  jobScraperExportBody,
  jobScraperListParams,
  parseJobScraperValues,
  SIZE_BAND_LABEL,
} from './jobScraperFilters';

const v = (o: Partial<typeof JOB_SCRAPER_URL_DEFAULTS> = {}) => ({ ...JOB_SCRAPER_URL_DEFAULTS, ...o });

describe('jobScraperFilters', () => {
  it('parses defaults', () => {
    const f = parseJobScraperValues(v());
    expect(f.band).toEqual([]);
    expect(f.role).toEqual([]);
    expect(f.dup).toBe('hide');
    expect(f.sort).toBe('posted');
    expect(f.page).toBe(1);
    expect(f.limit).toBe(DEFAULT_PAGE_SIZE);
  });

  it('drops unknown bands and roles', () => {
    expect(parseJobScraperValues(v({ band: 'le1k,huge' })).band).toEqual(['le1k']);
    expect(parseJobScraperValues(v({ role: 'backend,wizard' })).role).toEqual(['backend']);
  });

  it('bad page/limit/dates fall back', () => {
    const f = parseJobScraperValues(v({ page: 'x', limit: '7', from: '2026-1-1', to: 'nope' }));
    expect(f.page).toBe(1);
    expect(f.limit).toBe(DEFAULT_PAGE_SIZE);
    expect(f.from).toBe('');
    expect(f.to).toBe('');
  });

  it('list params join lists and omit empties', () => {
    const p = jobScraperListParams(parseJobScraperValues(v({ band: 'le1k,unknown', from: '2026-11-01' })));
    expect(p.size).toBe('le1k,unknown');
    expect(p.postedFrom).toBe('2026-11-01');
    expect('site' in p).toBe(false);
    expect(p.dup).toBe('hide');
  });


  it('nonswe filter maps to api and export params', () => {
    expect(jobScraperListParams(parseJobScraperValues(v({ nonswe: 'show' }))).nonswe).toBe('show');
    expect('nonswe' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
    expect(jobScraperExportBody(parseJobScraperValues(v({ nonswe: 'show' })), 'scraped').nonswe).toBe('show');
  });

  it('location: unknown values dropped; list param comma-joined, export body an array', () => {
    const f = parseJobScraperValues(v({ location: 'us,mars,worldwide' }));
    expect(f.location).toEqual(['us', 'worldwide']);
    expect(jobScraperListParams(f).location).toBe('us,worldwide');
    expect('location' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
    expect(jobScraperExportBody(f, 'scraped').location).toEqual(['us', 'worldwide']);
  });

  it('closed filter maps to api param', () => {
    expect(jobScraperListParams(parseJobScraperValues(v({ closed: 'show' }))).closed).toBe('show');
    expect('closed' in jobScraperListParams(parseJobScraperValues(v({ closed: 'junk' })))).toBe(false);
    expect('closed' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
  });

  it('run key maps to run param', () => {
    expect(jobScraperListParams(parseJobScraperValues(v({ run: 'r1' }))).run).toBe('r1');
    expect('run' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
  });
});

describe('teamDay', () => {
  it('rolls to the next day at 22:00 in the team time zone', () => {
    // 2026-12-06 21:59 and 22:00 in Chicago (UTC-6)
    expect(teamDay('America/Chicago', new Date('2026-12-07T03:59:00Z'))).toBe('2026-12-06');
    expect(teamDay('America/Chicago', new Date('2026-12-07T04:00:00Z'))).toBe('2026-12-07');
  });
});

describe('day Source filter', () => {
  const d = (o: Partial<typeof DAY_URL_DEFAULTS> = {}) => ({ ...DAY_URL_DEFAULTS, ...o });
  it('source is "" | scraped | manual | site:<name>; junk is no filter', () => {
    expect(daySource(d())).toBe('');
    expect(daySource(d({ source: 'manual' }))).toBe('manual');
    expect(daySource(d({ source: 'scraped' }))).toBe('scraped');
    expect(daySource(d({ source: 'site:builtin' }))).toBe('site:builtin');
    expect(daySource(d({ source: 'site:' }))).toBe('');
    expect(daySource(d({ source: 'bogus' }))).toBe('');
  });
  it('old site=<name> links read as site:<name>; a source pick wins', () => {
    expect(daySource(d({ site: 'dice' }))).toBe('site:dice');
    expect(daySource(d({ site: 'dice', source: 'manual' }))).toBe('manual');
  });
  it('the day list sends source, never site', () => {
    expect(dayJobsParams(d({ site: 'dice' }))).toMatchObject({ source: 'site:dice' });
    expect('site' in dayJobsParams(d({ site: 'dice' }))).toBe(false);
    expect(dayJobsParams(d({ source: 'manual' })).source).toBe('manual');
    expect('source' in dayJobsParams(d())).toBe(false);
  });
  it('Clear all counts the source', () => {
    expect(dayCanClear(d({ source: 'manual' }))).toBe(true);
    expect(dayCanClear(d({ site: 'dice' }))).toBe(true);
    expect(dayCanClear(d())).toBe(false);
  });
});

describe('day review defaults: the team targets US remote jobs', () => {
  it('sends remote / not-stated work mode and US-eligible locations unless changed', () => {
    const p = dayJobsParams(DAY_URL_DEFAULTS);
    expect(p.workMode).toBe('remote,unknown');
    expect(p.location).toBe('us,worldwide,americas,not_stated');
  });
});

describe('Size bands', () => {
  it('offers Cannot be verified after Unknown', () => {
    expect(Object.entries(SIZE_BAND_LABEL)).toEqual([
      ['le1k', '≤1k'], ['1k_5k', '1k–5k'], ['gt5k', '5k+'], ['unknown', 'Unknown'], ['unverified', 'Cannot be verified'],
    ]);
  });
});
