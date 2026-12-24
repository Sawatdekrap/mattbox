import type { Board, Slot } from './board';
import type { Cell, MatchView } from './messages';

/** A player, as the modes see them. */
export interface Contender {
  readonly id: string;
  readonly look: number;
  out: boolean;
  score: number;
  tapMs: number | null;
}

/** What the game gives a mode to play with. */
export interface Table {
  readonly board: Board;
  /** Everyone in the match, in join order, whether or not their phone is still on the table. */
  contenders(): Contender[];
  now(): number;
  /** Runs fn after ms, replacing whatever was scheduled under the same key. */
  schedule(key: string, ms: number, fn: () => void): void;
  cancel(key: string): void;
  /** A random integer in [0, max). */
  random(max: number): number;
  /** Sends every page the new state. */
  update(): void;
  /** Sends just this player's score to the big screen: cheaper, for scores that change a lot. */
  scored(player: Contender): void;
  /** Tells a phone that the tap on one of its pads was wrong. */
  wrong(slot: Slot): void;
  /** Tells a phone that the tap on one of its pads was right, and whose icon belongs there. */
  right(slot: Slot, look: number): void;
  /** Ends the match. `ranking` is best first, with players who tied grouped together. */
  finish(ranking: string[][], winners: string[]): void;
}

/**
 * The rules of one mode. Phones and players are separate things: anyone can tap any phone, so a
 * player whose phone drops off the table plays on, and the mode only loses its pads.
 */
export interface Mode {
  view(): Partial<MatchView>;
  start(): void;
  /** A tap on a pad. `cell` is what was lit there when it was tapped, or null for a dark one. */
  tap(slot: Slot, cell: Cell | null, ms: number): void;
  /** Phones joined or left the table. `lost` is what was lit on those that left. */
  phonesChanged(lost: Cell[]): void;
  /** A player was removed from the match. At least one other is left. */
  left(playerId: string): void;
}

export function shuffled<T>(items: readonly T[], random: (max: number) => number): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = random(index + 1);
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}
