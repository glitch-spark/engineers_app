import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE } from '../components/Pagination';
import {
  JOB_SCRAPER_URL_DEFAULTS,
  teamDay,
  jobScraperCanClear,
  jobScraperExportBody,
  jobScraperListParams,
  parseJobScraperValues,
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

  it('canClear false on defaults and true after a band', () => {
    expect(jobScraperCanClear(v())).toBe(false);
    expect(jobScraperCanClear(v({ band: 'le1k' }))).toBe(true);
  });

  it('nonswe filter maps to api and export params', () => {
    expect(jobScraperListParams(parseJobScraperValues(v({ nonswe: 'show' }))).nonswe).toBe('show');
    expect('nonswe' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
    expect(jobScraperExportBody(parseJobScraperValues(v({ nonswe: 'show' })), 'scraped').nonswe).toBe('show');
  });

  it('location: unknown values dropped; list param comma-joined, export body an array; a filter for Clear', () => {
    const f = parseJobScraperValues(v({ location: 'us,mars,worldwide' }));
    expect(f.location).toEqual(['us', 'worldwide']);
    expect(jobScraperListParams(f).location).toBe('us,worldwide');
    expect('location' in jobScraperListParams(parseJobScraperValues(v()))).toBe(false);
    expect(jobScraperExportBody(f, 'scraped').location).toEqual(['us', 'worldwide']);
    expect(jobScraperCanClear(v({ location: 'us' }))).toBe(true);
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
