import { compareScores } from '../../src/game/gauntlet/minigames';
import type { Detail } from '../../src/game/gauntlet/minigames';
import type { RoundView } from './common';
import type { GameContext } from './games/context';

/** Progress goes to the big screen at most this often. Final scores go at once. */
export const PROGRESS_EVERY_MS = 150;

interface Score {
  value: number;
  live?: number;
  detail?: Detail;
}

/**
 * Sends a phone's scores to the game, and gets them there when the phone drops out mid-round:
 *
 * - A final score sent while the link was down is sent again once the phone is back.
 * - A page that reloaded plays the minigame again in the time left, and keeps its better score.
 */
export class ScoreSender {
  /** The last final score, and the seed of its round. Round numbers start again with each match. */
  private last?: { n: number; seed: number; score: Score };

  constructor(private readonly send: (message: Record<string, unknown>) => void) {}

  /** This phone's final score in the round, if it has one: it shouldn't play the minigame again. */
  finalIn(round: RoundView): number | null {
    if (round.mine?.final) return round.mine.value;
    return this.lastIn(round)?.value ?? null;
  }

  /** Call on every state in play: sends the final score again if the game never got it. */
  catchUp(round: RoundView): void {
    const score = this.lastIn(round);
    if (score && !round.mine?.final) this.sendScore(round, score, true);
  }

  /**
   * The `report` for a minigame about to start. `onFinal` gets the score that counts. A score the
   * game already has is from before this page reloaded, and stands until it's beaten.
   */
  start(round: RoundView, onFinal: (value: number) => void): GameContext['report'] {
    const earlier = round.mine;
    const better = (score: Score): Score =>
      earlier && compareScores(round.game, earlier.value, score.value) < 0
        ? {
            value: earlier.value,
            // Where the big screen shows the score itself, it goes on showing the better one.
            live: score.live === score.value ? earlier.value : score.live,
            detail: earlier.detail,
          }
        : score;
    let done = false;
    let lastSent = 0;
    let pending: Score | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      if (!pending || done) return;
      // The game already has the earlier score, so there's nothing to say until it's beaten.
      if (better(pending) === pending) this.sendScore(round, pending, false);
      lastSent = Date.now();
      pending = undefined;
    };
    return (value, final, live, detail) => {
      if (done) return;
      if (!final) {
        pending = { value, live, detail };
        timer ??= setTimeout(flush, Math.max(0, PROGRESS_EVERY_MS - (Date.now() - lastSent)));
        return;
      }
      done = true;
      clearTimeout(timer);
      const score = better({ value, live, detail });
      this.last = { n: round.n, seed: round.seed, score };
      this.sendScore(round, score, true);
      onFinal(score.value);
    };
  }

  private lastIn(round: RoundView): Score | undefined {
    return this.last?.n === round.n && this.last.seed === round.seed ? this.last.score : undefined;
  }

  private sendScore(round: RoundView, score: Score, final: boolean): void {
    this.send({ t: 'score', round: round.n, ...score, final });
  }
}
