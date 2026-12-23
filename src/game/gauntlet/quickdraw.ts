/**
 * Quick Draw: a gunslinger duel. The phone waits for "DRAW!", then the first tap fires. Taps before
 * the draw are flinches, which cost time, and from level 2 the scene twitches to bait them. This file
 * is shared by the server, the big screen and phones, so it must stay free of Node and DOM APIs.
 */
import {
  HARD_FROM_LEVEL,
  isHard,
  QUICKDRAW_FLINCH_MS,
  QUICKDRAW_LATEST_MS,
  QUICKDRAW_NO_SHOT,
  seededRandom,
} from './minigames';

/**
 * Fake-outs: the opponent's hand jerks toward the holster, a tumbleweed rolls past, a crow flaps off
 * its post, or the bell in the distant tower rings.
 */
export type TwitchKind = 'hand' | 'tumbleweed' | 'crow' | 'bell';
export const TWITCH_KINDS: readonly TwitchKind[] = ['hand', 'tumbleweed', 'crow', 'bell'];

export interface Twitch {
  /** When it happens, in ms after the start. */
  atMs: number;
  kind: TwitchKind;
}

export interface DrawPlan {
  /** When the opponent draws, in ms after the start. */
  drawAtMs: number;
  /** Fake-outs before the draw, in time order, each a different kind. */
  twitches: Twitch[];
}

/** The draw never comes sooner than this, so everyone has a moment to settle. */
export const QUICKDRAW_EARLIEST_MS = 1200;
/** No twitch lands this close before the draw, so a twitch never blurs into the real thing. */
export const TWITCH_CLEAR_MS = 350;
/** The first twitch waits this long, so the scene has settled before anything moves. */
const TWITCH_FROM_MS = 600;
/** Twitches sit at least this far apart, so each one reads on its own. */
const TWITCH_GAP_MS = 450;
/** By this level the wait can be anything from the earliest to the latest. */
const WIDEST_LEVEL = 7;

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * When the opponent draws, and the fake-outs before it. Low levels draw 2.5 to 4.5 seconds in. As
 * the level rises the range widens towards 1.2 to 7 seconds, and more and more often the wait is
 * pushed to one end, so it's either over almost at once or drags on. Twitches start at level 2 with
 * one, and the hard variant has 2 to 4.
 */
export function drawPlan(seed: number, level: number): DrawPlan {
  const random = seededRandom(seed);
  const drawAtMs = drawTime(random, level);
  const kinds = shuffled(random, TWITCH_KINDS).slice(0, twitchCount(random, level));
  const twitches = twitchTimes(random, kinds.length, drawAtMs).map((atMs, index) => ({
    atMs,
    kind: kinds[index],
  }));
  return { drawAtMs, twitches };
}

function drawTime(random: () => number, level: number): number {
  const spread = Math.min(1, Math.max(0, level) / WIDEST_LEVEL);
  const lo = 2500 - (2500 - QUICKDRAW_EARLIEST_MS) * spread;
  const hi = 4500 + (QUICKDRAW_LATEST_MS - 4500) * spread;
  const roll = random();
  const at = random();
  // Some of the time, only when the range has widened, the wait goes to its very short or long end.
  let ms = lo + at * (hi - lo);
  if (roll < spread * 0.25) ms = lo + at * 400;
  else if (roll < spread * 0.5) ms = hi - at * 1000;
  return Math.round(Math.min(QUICKDRAW_LATEST_MS, Math.max(QUICKDRAW_EARLIEST_MS, ms)));
}

function twitchCount(random: () => number, level: number): number {
  if (isHard(level)) {
    const most = Math.min(4, 2 + Math.floor((level - HARD_FROM_LEVEL) / 2));
    return 2 + Math.floor(random() * (most - 1));
  }
  return level >= 2 ? 1 : 0;
}

/**
 * Spreads up to `count` twitches over the wait before the draw: one in each equal slice of it, so
 * they never bunch up. A short wait has room for fewer, and the rest are dropped. The last can land
 * right up to TWITCH_CLEAR_MS before the draw, where it's most tempting.
 */
function twitchTimes(random: () => number, count: number, drawAtMs: number): number[] {
  const window = drawAtMs - TWITCH_CLEAR_MS - TWITCH_FROM_MS;
  if (window < 0 || count === 0) return [];
  const fits = Math.min(count, Math.max(1, Math.floor(window / TWITCH_GAP_MS)));
  const slice = window / fits;
  const times: number[] = [];
  for (let index = 0; index < fits; index += 1) {
    // Each twitch keeps clear of the end of its slice, so the next one is far enough away. The
    // last has nothing after it but the draw, so it can use its whole slice.
    const last = index === fits - 1;
    const room = last ? slice : Math.max(0, slice - TWITCH_GAP_MS);
    times.push(Math.round(TWITCH_FROM_MS + index * slice + random() * room));
  }
  return times;
}

function shuffled<T>(random: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/**
 * The duel's score, in seconds: the reaction time plus half a second for every flinch, capped at
 * QUICKDRAW_NO_SHOT. A player who never fired after the draw scores QUICKDRAW_NO_SHOT. Lower is
 * better.
 */
export function quickdrawScore(reactionMs: number | null, flinches: number): number {
  if (reactionMs === null) return QUICKDRAW_NO_SHOT;
  const total = Math.max(0, reactionMs) + Math.max(0, flinches) * QUICKDRAW_FLINCH_MS;
  return Math.min(QUICKDRAW_NO_SHOT, round2(total / 1000));
}

/**
 * How long after the draw the opponent's shot lands for a player with this many flinches: the
 * slowest reaction that still scores within the bar, plus the 5ms that rounding forgives. A shot
 * fired any later scores over the bar.
 */
export function opponentFiresAfterMs(bar: number, flinches: number): number {
  return Math.max(0, bar * 1000 + 5 - flinches * QUICKDRAW_FLINCH_MS);
}
