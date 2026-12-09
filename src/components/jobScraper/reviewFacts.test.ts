import { describe, expect, it } from 'vitest';
import { ROLE_LABEL } from '../../lib/jobScraperFilters';
import { jobFit, jobWarning, postedAge } from './reviewFacts';

describe('reviewFacts unknowns', () => {
  it('leaves an unknown role (no title yet) out of the fit line and the warning', () => {
    const job = { role: 'unknown' as const, sizeBand: 'unknown' as const, facts: null };
    expect(jobFit(job)).toBe('');
    expect(jobWarning(job)).toBe('');
    expect(ROLE_LABEL.unknown).toBe('Unknown');
  });

  it('shows no age for an unknown posted date', () => {
    expect(postedAge(null)).toBe('');
  });
});
