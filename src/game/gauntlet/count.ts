/**
 * Head Count: a bunch of shapes flashes up, then vanishes, and players punch in how many they saw.
 * The furthest off loses. Like minigames.ts, this must stay free of Node and DOM APIs: the server
 * and the big screen may import it too.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

export type CountKind = 'circle' | 'square' | 'triangle' | 'star';
export const COUNT_KINDS: readonly CountKind[] = ['circle', 'square', 'triangle', 'star'];
export const COUNT_COLORS = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#ff8a3d'];
/**
 * The board's height over its width. Phones draw the board at exactly this shape, whatever the
 * screen, so the gaps planned between shapes hold and none of them overlap.
 */
export const COUNT_ASPECT = 1.4;

export interface CountShape {
  /** The shape's middle, from 0 to 1 across the board. */
  x: number;
  /** The shape's middle, from 0 to 1 down the board. */
  y: number;
  /** How wide it is, as a share of the board's width. It fits in a circle this wide. */
  size: number;
  kind: CountKind;
  color: string;
  /** How far it's turned, in degrees. */
  angle: number;
}

export interface CountPlan {
  shapes: CountShape[];
  /** How long the shapes stay up once they've all popped in. */
  flashMs: number;
}

/** The space kept clear between two shapes, and between a shape and the edge, in board widths. */
const GAP = 0.025;
const EDGE = 0.02;
const TRIES = 600;

const round3 = (value: number) => Math.round(value * 1000) / 1000;

const between = (random: () => number, lo: number, hi: number) =>
  lo + Math.floor(random() * (hi - lo + 1));

/** The fewest and most shapes a round can have at this level. */
export function countRange(level: number): { lo: number; hi: number } {
  if (!isHard(level)) return { lo: 5 + level, hi: 12 + 2 * level };
  const step = level - HARD_FROM_LEVEL;
  return { lo: Math.min(30, 15 + 2 * step), hi: Math.min(40, 24 + 3 * step) };
}

/**
 * Every shape's size, biggest first. Easy rounds use one size, picked so the most shapes the level
 * allows still fit comfortably. Hard rounds mix three clearly different sizes, mostly small ones,
 * so big shapes can't be counted as a stand-in for the total.
 */
function sizesFor(random: () => number, count: number, level: number, hi: number): number[] {
  if (!isHard(level)) {
    const size = round3(Math.min(0.16, Math.sqrt(0.55 / hi) - 0.035));
    return Array.from({ length: count }, () => size);
  }
  const scale = Math.min(1, Math.sqrt(28 / hi));
  const tiers = [0.15, 0.1, 0.065].map(size => round3(size * scale));
  // One big for every two middling and three small, with at least one of each so the mix is clear.
  const sizes = [...tiers];
  while (sizes.length < count) sizes.push(tiers[[0, 1, 1, 2, 2, 2][Math.floor(random() * 6)]]);
  return sizes.sort((a, b) => b - a);
}

/** A spot for a shape this big that keeps clear of the edges and every shape placed so far. */
function placeShape(
  random: () => number,
  size: number,
  placed: readonly CountShape[]
): { x: number; y: number } | undefined {
  const radius = size / 2;
  const marginX = EDGE + radius;
  const marginY = (EDGE + radius) / COUNT_ASPECT;
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const x = round3(marginX + random() * (1 - 2 * marginX));
    const y = round3(marginY + random() * (1 - 2 * marginY));
    const clear = placed.every(
      other =>
        Math.hypot(other.x - x, (other.y - y) * COUNT_ASPECT) >= radius + other.size / 2 + GAP
    );
    if (clear) return { x, y };
  }
  return undefined;
}

/**
 * Shapes scattered over the board with clear space around each one, so every one can be counted.
 * Level 0 has 5 to 12, all the same size and kind, and the count grows with the level. From
 * HARD_FROM_LEVEL there are 15 to 40, in three sizes and all four kinds. The flash starts at 1.5
 * seconds and shrinks to 0.9.
 */
export function countPlan(seed: number, level: number): CountPlan {
  const random = seededRandom(seed);
  const hard = isHard(level);
  const { lo, hi } = countRange(level);
  const count = between(random, lo, hi);
  const kind = COUNT_KINDS[Math.floor(random() * COUNT_KINDS.length)];
  const shapes: CountShape[] = [];
  for (const size of sizesFor(random, count, level, hi)) {
    const spot = placeShape(random, size, shapes);
    // A board too full for one more just has one fewer. The count is whatever was placed.
    if (!spot) continue;
    const shapeKind = hard ? COUNT_KINDS[Math.floor(random() * COUNT_KINDS.length)] : kind;
    shapes.push({
      ...spot,
      size,
      kind: shapeKind,
      color: COUNT_COLORS[Math.floor(random() * COUNT_COLORS.length)],
      angle: shapeKind === 'circle' ? 0 : Math.floor(random() * 360),
    });
  }
  return { shapes, flashMs: Math.max(900, 1500 - 60 * level) };
}

/**
 * How far off a guess is, in percent of the real count, to one decimal and at most 100. No guess
 * scores 100, the worst.
 */
export function countScore(guess: number | null, actual: number): number {
  if (guess === null || !Number.isFinite(guess)) return 100;
  if (actual <= 0) return guess === 0 ? 0 : 100;
  const off = (Math.abs(guess - actual) / actual) * 100;
  return Math.min(100, Math.round(off * 10) / 10);
}
