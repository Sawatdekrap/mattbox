/** Samples older than this no longer count, so a computer whose clock is set anew is followed. */
const KEEP_MS = 60_000;

/**
 * The game's clock, as this page knows it, so every screen counts down together.
 *
 * Each state says what the time was when the big screen sent it. The time it took to get here makes
 * that look early, and one held up on bad Wi-Fi looks a lot earlier. So this goes by the message
 * that was held up least of those lately, not by the last one.
 */
export class GameClock {
  private samples: { at: number; offset: number }[] = [];
  private offset = 0;

  constructor(private readonly local: () => number = Date.now) {}

  now(): number {
    return this.local() + this.offset;
  }

  /** Takes in the time a message was sent, on the game's clock. */
  sync(sentAt: number): void {
    if (!Number.isFinite(sentAt) || sentAt <= 0) return;
    const at = this.local();
    // A sample from the future is from before this phone's own clock was set back.
    this.samples = this.samples.filter(s => s.at <= at && at - s.at < KEEP_MS);
    this.samples.push({ at, offset: sentAt - at });
    this.offset = Math.max(...this.samples.map(s => s.offset));
  }

  /** Forgets what it knew: a new link may be to a big screen that has reloaded, or another one. */
  reset(): void {
    this.samples = [];
  }
}
