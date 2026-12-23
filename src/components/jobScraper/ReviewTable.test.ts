import { describe, expect, it } from 'vitest';
import type { DayJob } from '../../api/endpoints';
import { jobNotes } from './ReviewTable';

describe('jobNotes', () => {
  it('says "Fetching details" only while the job has no title yet', () => {
    expect(jobNotes({ details: 'pending', title: '' } as DayJob)).toContain('Fetching details');
    expect(jobNotes({ details: 'fetching', title: 'Backend Engineer' } as DayJob)).not.toContain('Fetching details');
  });
});

describe('jobNotes: company repeats', () => {
  it('says when the company was approved, for a job the Duplicates filter shows', () => {
    expect(jobNotes({ details: 'done', title: 'x', companyRepeat: '2026-12-14' } as DayJob)).toContain('Company approved Dec 14');
    expect(jobNotes({ details: 'done', title: 'x', companyRepeat: null } as DayJob)).not.toContain('Company approved');
  });
});
