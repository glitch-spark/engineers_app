// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

vi.mock('./notify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { notify } from './notify';
import { useAsyncAction } from './useAsyncAction';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useAsyncAction', () => {
  it('runs the action once while it is pending (a double click sends one request)', async () => {
    const d = deferred<string>();
    const fn = vi.fn(() => d.promise);
    const { result } = renderHook(() => useAsyncAction(fn));

    let first!: Promise<string | undefined>;
    let second!: Promise<string | undefined>;
    act(() => {
      first = result.current.run();
      second = result.current.run();
    });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(result.current.pending).toBe(true);
    await expect(second).resolves.toBeUndefined();

    await act(async () => {
      d.resolve('done');
      await first;
    });
    await expect(first).resolves.toBe('done');
    expect(result.current.pending).toBe(false);
  });

  it('can run again once the first call has settled', async () => {
    const fn = vi.fn(async (n: number) => n * 2);
    const { result } = renderHook(() => useAsyncAction(fn));
    await act(async () => {
      await result.current.run(1);
    });
    let value: number | undefined;
    await act(async () => {
      value = await result.current.run(2);
    });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(value).toBe(4);
  });

  it('reports a failure through notify.error with the fallback text and resolves undefined', async () => {
    const err = new Error('boom');
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useAsyncAction(() => Promise.reject(err), { error: "Couldn't save", onError }),
    );
    let value: unknown = 'unset';
    await act(async () => {
      value = await result.current.run();
    });
    expect(value).toBeUndefined();
    expect(notify.error).toHaveBeenCalledWith(err, "Couldn't save");
    expect(onError).toHaveBeenCalledWith(err);
    expect(result.current.pending).toBe(false);
  });

  it('error: false skips the toast but still calls onError', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useAsyncAction(() => Promise.reject(new Error('x')), { error: false, onError }),
    );
    await act(async () => {
      await result.current.run();
    });
    expect(notify.error).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('shows the success toast (text or built from the result) and calls onSuccess with the result', async () => {
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useAsyncAction(async () => 3, { success: (n) => `Moved ${n} jobs`, onSuccess }),
    );
    await act(async () => {
      await result.current.run();
    });
    expect(notify.success).toHaveBeenCalledWith('Moved 3 jobs');
    expect(onSuccess).toHaveBeenCalledWith(3);
  });

  it('uses the latest function passed on re-render', async () => {
    const a = vi.fn(async () => 'a');
    const b = vi.fn(async () => 'b');
    const { result, rerender } = renderHook(({ fn }) => useAsyncAction(fn), { initialProps: { fn: a } });
    rerender({ fn: b });
    let value: string | undefined;
    await act(async () => {
      value = await result.current.run();
    });
    expect(a).not.toHaveBeenCalled();
    expect(value).toBe('b');
  });
});
