import { describe, expect, it } from 'vitest';
import { trendRows, WEAK_SCORE } from './scoreTrend';

const p = (o: Partial<Parameters<typeof trendRows>[0][number]> = {}) => ({
  interviewId: 'i1', roundId: 'r1', stage: 'technical', companyName: 'Acme', scheduledAt: '2026-10-06T15:00:00Z', score: 72, ...o,
});

describe('trendRows', () => {
  it('maps points to chart rows with a day label and stage label', () => {
    const [r] = trendRows([p()]);
    expect(r.label).toBe('Oct 6');
    expect(r.company).toBe('Acme');
    expect(r.score).toBe(72);
    expect(r.stageLabel.length).toBeGreaterThan(0);
    expect(r.key).toBe('i1:r1');
  });
  it('drops points without a date and sorts by date', () => {
    const rows = trendRows([p({ roundId: 'b', scheduledAt: '2026-10-08T00:00:00Z' }), p({ roundId: 'x', scheduledAt: null }), p({ roundId: 'a' })]);
    expect(rows.map((r) => r.key)).toEqual(['i1:a', 'i1:b']);
  });
  it('exposes the weak threshold', () => expect(WEAK_SCORE).toBe(55));
});
