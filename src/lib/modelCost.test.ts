import { describe, expect, it } from 'vitest';
import { formatPricePerM, formatTokens, formatUsd, modelOptionLabel } from './modelCost';

describe('modelOptionLabel', () => {
  const sonnet = { label: 'Sonnet 5.5', tag: 'Best value', estCostUsd: 0.062 };

  it('is the name, the tag and the estimated cost of one run', () => {
    expect(modelOptionLabel(sonnet)).toBe('Sonnet 5.5 · Best value · ~$0.06/run');
  });

  it('leaves the tag out when compact, never the price', () => {
    expect(modelOptionLabel(sonnet, true)).toBe('Sonnet 5.5 · ~$0.06/run');
  });

  it('skips an empty tag and says when the price is unknown', () => {
    expect(modelOptionLabel({ label: 'X', tag: '', estCostUsd: null })).toBe('X · cost n/a');
    expect(modelOptionLabel({ label: 'Haiku 5.5', estCostUsd: 0.0031 })).toBe('Haiku 5.5 · ~$0.003/run');
  });
});

describe('prices and tokens', () => {
  it('shows a per-million price without needless decimals', () => {
    expect(formatPricePerM(2)).toBe('$2');
    expect(formatPricePerM(10)).toBe('$10');
    expect(formatPricePerM(0.5)).toBe('$0.50');
    expect(formatPricePerM(0.1)).toBe('$0.10');
    expect(formatPricePerM(4.5)).toBe('$4.50');
  });

  it('groups thousands in token counts', () => {
    expect(formatTokens(800)).toBe('800');
    expect(formatTokens(21000)).toBe('21,000');
  });

  it('keeps the existing cost format', () => {
    expect(formatUsd(0.0031)).toBe('$0.003');
    expect(formatUsd(0.12)).toBe('$0.12');
  });
});
