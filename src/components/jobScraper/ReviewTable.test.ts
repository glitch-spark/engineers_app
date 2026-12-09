import { describe, expect, it } from 'vitest';
import type { DayJob } from '../../api/endpoints';
import { jobNotes } from './ReviewTable';

describe('jobNotes', () => {
  it('says "Fetching details" only while the job has no title yet', () => {
    expect(jobNotes({ details: 'pending', title: '' } as DayJob)).toContain('Fetching details');
    expect(jobNotes({ details: 'fetching', title: 'Backend Engineer' } as DayJob)).not.toContain('Fetching details');
  });
});
