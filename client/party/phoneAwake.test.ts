import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhoneAwake } from './phoneAwake';

/** Lets the lock's promises settle. */
const settle = () => new Promise(resolve => setTimeout(resolve));

describe('PhoneAwake', () => {
  let page: EventTarget & { visibilityState: string };
  let taps: EventTarget;
  let locks: { released: boolean; release: () => Promise<void> }[];
  const request = vi.fn();

  beforeEach(() => {
    page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    taps = new EventTarget();
    locks = [];
    request.mockReset().mockImplementation(async () => {
      const lock = {
        released: false,
        release: async () => {
          lock.released = true;
        },
      };
      locks.push(lock);
      return lock;
    });
    vi.stubGlobal('document', page);
    vi.stubGlobal('addEventListener', taps.addEventListener.bind(taps));
    vi.stubGlobal('navigator', { wakeLock: { request } });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('leaves the screen alone until the phone is in a game', async () => {
    new PhoneAwake();
    taps.dispatchEvent(new Event('click'));
    await settle();
    expect(request).not.toHaveBeenCalled();
  });

  it('asks once, however often it is told to', async () => {
    const awake = new PhoneAwake();
    awake.keep(true);
    awake.keep(true);
    await settle();
    taps.dispatchEvent(new Event('click'));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('asks again on a tap after being refused', async () => {
    request.mockRejectedValueOnce(new Error('needs a tap'));
    new PhoneAwake().keep(true);
    await settle();
    expect(locks).toHaveLength(0);
    taps.dispatchEvent(new Event('click'));
    await settle();
    expect(locks).toHaveLength(1);
  });

  it('asks again when the page comes back', async () => {
    new PhoneAwake().keep(true);
    await settle();
    locks[0].released = true;
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(1);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('lets the screen sleep after leaving, even while still asking', async () => {
    const awake = new PhoneAwake();
    awake.keep(true);
    awake.keep(false);
    await settle();
    expect(locks[0].released).toBe(true);
  });
});
