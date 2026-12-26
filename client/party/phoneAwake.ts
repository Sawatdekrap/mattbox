/**
 * Keeps a phone's screen on while it's in a game, lobby included. A phone that locks drops its link
 * to the big screen, and misses the start if that happens while everyone's waiting.
 *
 * Browsers let go of the lock whenever the page is hidden, and can refuse it until the page has been
 * tapped or to save battery, so this asks again when the page comes back and on every tap. Pages
 * over plain http can't have it at all.
 */
export class PhoneAwake {
  private wanted = false;
  private asking = false;
  private lock?: WakeLockSentinel;

  constructor() {
    const ask = () => void this.ask();
    document.addEventListener('visibilitychange', ask);
    addEventListener('click', ask, true);
  }

  /** Keeps the screen on from now on, or lets it sleep again. */
  keep(on: boolean): void {
    this.wanted = on;
    if (on) void this.ask();
    else this.letGo();
  }

  private async ask(): Promise<void> {
    if (!this.wanted || this.asking || (this.lock && !this.lock.released)) return;
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    this.asking = true;
    try {
      this.lock = await navigator.wakeLock.request('screen');
      // Left the game while asking.
      if (!this.wanted) this.letGo();
    } catch {
      // Refused: the next tap asks again.
    } finally {
      this.asking = false;
    }
  }

  private letGo(): void {
    void this.lock?.release().catch(() => {});
    this.lock = undefined;
  }
}
