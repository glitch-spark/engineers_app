import { describe, expect, it } from 'vitest';
import { DIMENSION_LABELS, canRegenerateEvaluation, isPending, scoreTone } from './evaluationView';

describe('scoreTone', () => {
  it('buckets at 75 and 55', () => {
    expect(scoreTone(75)).toBe('good');
    expect(scoreTone(74)).toBe('ok');
    expect(scoreTone(55)).toBe('ok');
    expect(scoreTone(54)).toBe('weak');
  });
});

describe('isPending', () => {
  it('is true only for a pending evaluation', () => {
    expect(isPending({ status: 'pending' })).toBe(true);
    expect(isPending({ status: 'ready' })).toBe(false);
    expect(isPending(null)).toBe(false);
    expect(isPending(undefined)).toBe(false);
  });
});

describe('DIMENSION_LABELS', () => {
  it('names the seven dimensions', () => {
    expect(Object.keys(DIMENSION_LABELS)).toHaveLength(7);
    expect(DIMENSION_LABELS.roleFit).toBe('Role fit');
  });
});

describe('canRegenerateEvaluation', () => {
  const round = { caller: { enabled: true, callerKind: 'user' as const, callerId: 'u2' } };
  it('allows admin, owner and the assigned user caller', () => {
    expect(canRegenerateEvaluation({ id: 'a', role: 'admin' }, 'o', round)).toBe(true);
    expect(canRegenerateEvaluation({ id: 'o', role: 'staff' }, 'o', round)).toBe(true);
    expect(canRegenerateEvaluation({ id: 'u2', role: 'staff' }, 'o', round)).toBe(true);
  });
  it('denies others, external callers and disabled callers', () => {
    expect(canRegenerateEvaluation({ id: 'x', role: 'interview_manager' }, 'o', round)).toBe(false);
    expect(canRegenerateEvaluation({ id: 'u2', role: 'staff' }, 'o', { caller: { enabled: true, callerKind: 'external', callerId: 'u2' } })).toBe(false);
    expect(canRegenerateEvaluation({ id: 'u2', role: 'staff' }, 'o', { caller: { enabled: false, callerKind: 'user', callerId: 'u2' } })).toBe(false);
    expect(canRegenerateEvaluation(null, 'o', round)).toBe(false);
  });
});
