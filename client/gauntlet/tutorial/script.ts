/** How a tutorial is acted out: the shape of a script, and the sums that play it. No DOM work here. */
import { READ_MS } from '../../../src/game/gauntlet/tutorials';
import type { GameContext, RunningGame } from '../games/context';
import { along, easeOut } from './gestures';
import type { Touch } from './gestures';

/** An area of the screen, in viewport pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Finds something in the running game. Asked every frame, so it can follow things that move. */
export type Anchor = (stage: HTMLElement) => Box | null;

/** At this time in the step, the game's own clock reads this. Holding it still pauses the game. */
export type Keyframe = readonly [stepMs: number, gameMs: number];

/** Something lit up while the rest of the screen is dimmed. Times are from the start of the step. */
export interface Spot {
  on: Anchor;
  from: number;
  /** Stays lit to the end of the step if left out. */
  until?: number;
  /** `dont` rings it in red, with a cross. */
  tone: 'do' | 'dont';
  /** Round by default, or a `box` with rounded corners, for panels and halves of the screen. */
  shape?: 'round' | 'box';
}

export interface StepScript {
  clock: readonly Keyframe[];
  spots: readonly Spot[];
  /** What the hands do, in order: see the makers in gestures.ts, such as tap() and drag(). */
  hand: readonly Touch<Anchor>[];
}

export interface TutorialScript {
  /** Starts the real minigame, with a plan made for the tutorial. */
  run(ctx: GameContext): RunningGame;
  /** Keyed by the step ids in src/game/gauntlet/tutorials.ts. */
  steps: Readonly<Record<string, StepScript>>;
}

/** The game's clock at a time in a step: straight lines between the keyframes. */
export function clockAt(keys: readonly Keyframe[], ms: number): number {
  let [fromMs, fromGame] = keys[0];
  for (const [toMs, toGame] of keys) {
    if (ms <= toMs) {
      if (toMs === fromMs) return toGame;
      return fromGame + ((toGame - fromGame) * (ms - fromMs)) / (toMs - fromMs);
    }
    [fromMs, fromGame] = [toMs, toGame];
  }
  return fromGame;
}

/**
 * Which step is on, and how far into it. Each starts at -READ_MS, and nothing happens until it gets
 * to 0, so there's time to read its words. Past the end it stays on the end of the last one.
 */
export function stepAt(
  steps: readonly { ms: number }[],
  ms: number
): { index: number; ms: number } {
  let left = Math.max(0, ms);
  for (const [index, step] of steps.entries()) {
    if (left < READ_MS + step.ms) return { index, ms: left - READ_MS };
    left -= READ_MS + step.ms;
  }
  return { index: steps.length - 1, ms: steps.at(-1)!.ms };
}

/**
 * Never lights: it keeps the card clear of a place through a step of this length, such as where
 * something will turn up later in it. The card is put in place as the step starts.
 */
export const keepClear = (on: Anchor, stepMs: number): Spot => ({ on, from: stepMs, tone: 'do' });

const SPOT_MS = 260;

/** How far open a spotlight is, from 0 to 1. */
export function spotOpen(spot: Spot, ms: number): number {
  const opening = easeOut(along(ms, spot.from, spot.from + SPOT_MS));
  const closing =
    spot.until === undefined ? 1 : 1 - easeOut(along(ms, spot.until, spot.until + SPOT_MS));
  return Math.min(opening, closing);
}
