import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBusinessDate } from '../src/hooks/useBusinessDate';

afterEach(() => vi.useRealTimers());

describe('manual workspace date changes', () => {
  it('keeps the selected page day when a sleeping tab returns after midnight', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T18:59:50Z'));
    const { result, rerender } = renderHook(() => useBusinessDate());
    expect(result.current).toBe('2026-12-15');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    rerender();
    expect(result.current).toBe('2026-12-15');
  });

  it('uses the current business day on a newly opened page', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T18:59:50Z'));
    const previous = renderHook(() => useBusinessDate());
    expect(previous.result.current).toBe('2026-12-15');
    previous.unmount();
    vi.setSystemTime(new Date('2026-12-15T19:00:10Z'));
    const next = renderHook(() => useBusinessDate());
    expect(next.result.current).toBe('2026-12-16');
  });
});
