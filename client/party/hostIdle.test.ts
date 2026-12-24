import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_AFTER_MS, IdleWatch } from './hostIdle';

describe('IdleWatch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is idle only after the whole wait', () => {
    const watch = new IdleWatch();
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1);
    expect(watch.isIdle).toBe(false);
    vi.advanceTimersByTime(1);
    expect(watch.isIdle).toBe(true);
  });

  it('starts the wait again whenever the screen is used', () => {
    const watch = new IdleWatch();
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1);
    watch.used();
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1);
    expect(watch.isIdle).toBe(false);
    vi.advanceTimersByTime(1);
    expect(watch.isIdle).toBe(true);
    watch.used();
    expect(watch.isIdle).toBe(false);
  });
});
