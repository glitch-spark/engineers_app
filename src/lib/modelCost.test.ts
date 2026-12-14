import { describe, expect, it } from 'vitest';
import { formatUsd, modelOptionLabel } from './modelCost';

describe('modelOptionLabel', () => {
  const sonnet = { label: 'Sonnet 5.5', tag: 'Best value', estCostUsd: 0.062 };

  it('is the name, the tag and the estimated cost of one run', () => {
    expect(modelOptionLabel(sonnet)).toBe('Sonnet 5.5 · Best value · ~$0.06/run');
  });

  it('skips an empty tag and says when the price is unknown', () => {
    expect(modelOptionLabel({ label: 'X', tag: '', estCostUsd: null })).toBe('X · cost n/a');
    expect(modelOptionLabel({ label: 'Haiku 5.5', estCostUsd: 0.0031 })).toBe('Haiku 5.5 · ~$0.003/run');
  });
});

describe('formatUsd', () => {
  it('keeps the existing cost format', () => {
    expect(formatUsd(0.0031)).toBe('$0.003');
    expect(formatUsd(0.12)).toBe('$0.12');
  });
});
