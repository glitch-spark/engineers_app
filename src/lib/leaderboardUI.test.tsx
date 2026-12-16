// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Delta, deltaPct } from './leaderboardUI';

afterEach(cleanup);

describe('deltaPct', () => {
  it('counts: whole percent, "new" from nothing, null when both are 0', () => {
    expect(deltaPct(5, 4)).toBe(25);
    expect(deltaPct(3, 4)).toBe(-25);
    expect(deltaPct(7, 0)).toBe('new');
    expect(deltaPct(0, 0)).toBeNull();
  });

  it('rates: the gap in percentage points, not a relative %', () => {
    expect(deltaPct(0.066, 0.05, true)).toBe(1.6);
    expect(deltaPct(0.04, 0.05, true)).toBe(-1);
    expect(deltaPct(0.05, 0, true)).toBe('new');
    expect(deltaPct(0, 0, true)).toBeNull();
  });
});

describe('Delta', () => {
  it('reads "new" when the previous period had nothing', () => {
    const { container } = render(<Delta cur={7} prev={0} />);
    expect(container.textContent).toBe('new: nothing in the previous period');
  });

  it('says a rate change in points', () => {
    const { container } = render(<Delta cur={0.06} prev={0.05} rate />);
    expect(container.textContent).toBe('up +1.0 pt vs previous period');
  });
});
