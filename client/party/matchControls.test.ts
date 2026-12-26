import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARMED_MS, twoClicks, waitingFor } from './matchControls';

/** As much of a button as twoClicks uses: the tests run without a page. */
class FakeButton extends EventTarget {
  textContent = 'Stop match';
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
  };
  click(): void {
    this.dispatchEvent(new Event('click'));
  }
}

describe('twoClicks', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    const button = new FakeButton();
    const act = vi.fn();
    const reset = twoClicks(button as unknown as HTMLElement, 'Click again to stop', act);
    return { button, act, reset };
  }

  it('acts only on the second click, and then starts over', () => {
    const { button, act } = setup();
    button.click();
    expect(act).not.toHaveBeenCalled();
    expect(button.textContent).toBe('Click again to stop');
    expect(button.classes.has('armed')).toBe(true);
    button.click();
    expect(act).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Stop match');
    button.click();
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('forgets the first click after a while, or when reset', () => {
    const { button, act, reset } = setup();
    button.click();
    vi.advanceTimersByTime(ARMED_MS);
    expect(button.textContent).toBe('Stop match');
    button.click();
    reset();
    expect(button.classes.has('armed')).toBe(false);
    button.click();
    expect(act).not.toHaveBeenCalled();
  });
});

describe('waitingFor', () => {
  it('says how many more players a game needs', () => {
    expect(waitingFor(0, 3)).toBe('Waiting for 3 more players');
    expect(waitingFor(0)).toBe('Waiting for 1 more player');
    expect(waitingFor(2, 2)).toBe('');
  });
});
