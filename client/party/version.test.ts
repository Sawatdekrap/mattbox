import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_GAP_MS, HostUpdates } from './hostUpdates';
import { buildIn, isNewer } from './version';

const OLD = '2026-01-02T03:04:05.000Z-aaaaaaa';
const NEW = '2026-01-02T03:04:06.000Z-0000000';

describe('build stamps', () => {
  it('reads the stamp from a page', () => {
    expect(buildIn(`<head><meta name="build" content="${OLD}"></head>`)).toBe(OLD);
    expect(buildIn('<head></head>')).toBeNull();
  });

  it('only counts later builds as newer', () => {
    expect(isNewer(NEW, OLD)).toBe(true);
    expect(isNewer(OLD, NEW)).toBe(false);
    expect(isNewer(OLD, OLD)).toBe(false);
    expect(isNewer(undefined, OLD)).toBe(false);
    expect(isNewer(NEW, null)).toBe(false);
  });
});

describe('HostUpdates', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setUp({ newer = NEW as string | null, quiet = true, reloads = true } = {}) {
    const options = {
      findNewer: vi.fn(async () => newer),
      canReloadQuietly: () => quiet,
      reload: vi.fn(() => reloads),
      offer: vi.fn(),
    };
    return { options, updates: new HostUpdates(options) };
  }
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('reloads by itself when nobody has joined', async () => {
    const { options, updates } = setUp();
    updates.setState(true, 0);
    await settle();
    expect(options.reload).toHaveBeenCalledWith(NEW);
    expect(options.offer).not.toHaveBeenCalledWith(true);
  });

  it('offers a button instead when there are players, or the host is busy', async () => {
    for (const [players, quiet] of [
      [2, true],
      [0, false],
    ] as const) {
      const { options, updates } = setUp({ quiet });
      updates.setState(true, players);
      await settle();
      expect(options.reload).not.toHaveBeenCalled();
      expect(options.offer).toHaveBeenLastCalledWith(true);
    }
  });

  it('offers the button if it has already tried reloading', async () => {
    const { options, updates } = setUp({ reloads: false });
    updates.setState(true, 0);
    await settle();
    expect(options.offer).toHaveBeenLastCalledWith(true);
  });

  it('leaves a match alone, even one that starts while it is looking', async () => {
    const { options, updates } = setUp();
    updates.setState(false, 2);
    await settle();
    expect(options.findNewer).not.toHaveBeenCalled();
    updates.setState(true, 2);
    updates.setState(false, 2);
    await settle();
    expect(options.reload).not.toHaveBeenCalled();
    expect(options.offer).not.toHaveBeenCalledWith(true);
    updates.setState(true, 2);
    expect(options.offer).toHaveBeenLastCalledWith(true);
  });

  it('spaces out its checks', async () => {
    const { options, updates } = setUp({ newer: null });
    updates.setState(true, 0);
    updates.setState(true, 1);
    await settle();
    expect(options.findNewer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_GAP_MS);
    updates.check();
    expect(options.findNewer).toHaveBeenCalledTimes(2);
  });
});
