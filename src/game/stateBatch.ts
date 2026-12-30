import { unref } from './timers';

/** States to every page go out at least this far apart, unless the game has moved on. */
export const STATE_GAP_MS = 50;

/**
 * Decides when a game sends its state to everyone. A whole room can tap in the same moment (holding
 * to start, voting), and a state to every phone for each tap adds up to megabytes. So a state goes
 * out at once if none has lately, and any changes just after it share the next one.
 *
 * The state is built when it's sent, so one that waited is never out of date.
 */
export class StateBatch {
  private gap?: ReturnType<typeof setTimeout>;
  private waiting = false;
  private moment?: string;

  /** `gapMs` is asked each time, so tests can turn batching off with 0. */
  constructor(
    private readonly send: () => void,
    private readonly gapMs: () => number
  ) {}

  /**
   * Something changed. `moment` names where the game is, such as its phase and turn: when that's
   * new, everyone hears at once. Returns whether the state went out now.
   */
  update(moment: string): boolean {
    if (this.gap !== undefined && moment === this.moment) {
      this.waiting = true;
      return false;
    }
    this.moment = moment;
    this.sendNow();
    return true;
  }

  stop(): void {
    clearTimeout(this.gap);
    this.gap = undefined;
    this.waiting = false;
  }

  private sendNow(): void {
    this.stop();
    const ms = this.gapMs();
    if (ms > 0) {
      this.gap = setTimeout(() => {
        this.gap = undefined;
        if (this.waiting) this.sendNow();
      }, ms);
      unref(this.gap);
    }
    this.send();
  }
}
