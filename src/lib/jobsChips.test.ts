import { describe, expect, it } from 'vitest';
import { TONE_CLASS, chipText, chipTone, statusLabel } from './jobsChips';

const p = (state: string, extra = {}) => ({ accountId: 'a', name: 'Ana', state, score: 90, file: null, tailoredJobId: null, appliedAt: null, ...extra }) as never;

describe('profile status', () => {
  it('one tone per status: applied > ready to apply > state; tailoring and ready look different', () => {
    expect(chipTone(p('tailored', { appliedAt: '2026-12-01', readyAt: '2026-12-01' }))).toBe('applied');
    expect(chipTone(p('tailored', { readyAt: '2026-12-01' }))).toBe('ready');
    expect(chipTone(p('tailoring'))).toBe('tailoring');
    expect(TONE_CLASS.ready).not.toBe(TONE_CLASS.tailoring);
    expect(new Set(Object.values(TONE_CLASS)).size).toBe(Object.keys(TONE_CLASS).length);
  });

  it('labels: the panel pill and the chip say the same thing', () => {
    expect(statusLabel(p('tailored', { readyAt: 'x' }), 80)).toBe('Ready to apply');
    expect(chipText(p('tailored', { readyAt: 'x' }), 80)).toBe('Ana · ready to apply');
    expect(statusLabel(p('fixed'), 80)).toBe('Fixed resume');
    expect(statusLabel(p('low', { score: 60 }), 80)).toBe('Below 80');
  });
});
