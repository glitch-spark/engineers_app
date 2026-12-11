// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDataFor } from './useDataFor';

describe('useDataFor', () => {
  it('is false for the kept data of the previous key and true once the new key answers', () => {
    const a = { v: 'a' };
    const b = { v: 'b' };
    const { result, rerender } = renderHook(({ key, data }: { key: string; data: unknown }) => useDataFor(key, data), {
      initialProps: { key: 'w1', data: undefined as unknown },
    });
    expect(result.current).toBe(true);
    rerender({ key: 'w1', data: a });
    expect(result.current).toBe(true);
    rerender({ key: 'w2', data: a }); // SWR keeps w1's data while w2 loads or fails
    expect(result.current).toBe(false);
    rerender({ key: 'w2', data: b });
    expect(result.current).toBe(true);
  });
});
