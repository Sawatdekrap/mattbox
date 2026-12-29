// What drawing on a phone needs on both sides, for every game with a sketch pad (Mugshot and
// Squiggle). No runtime dependencies, so phones stay small.

/** What sketches are drawn on. */
export const PAPER = '#fff7e3';

/** The sketch pad's size. Points on it are whole numbers. */
export const PAD_WIDTH = 600;
export const PAD_HEIGHT = 720;
/** Line widths, by index: thin and thick. */
export const BRUSHES: readonly number[] = [9, 34];
/** The colours offered beside the picker, which gives any other. */
export const INKS: readonly string[] = [
  '#1b1d0e',
  '#fff7e3',
  '#9b97a3',
  '#875231',
  '#ffcfae',
  '#f26d60',
  '#c22b2b',
  '#ff9d4d',
  '#ffd84f',
  '#86d36b',
  '#2f8a45',
  '#4fc9c4',
  '#3274d6',
  '#8446c9',
  '#ff8dba',
];

/** The most one sketch can hold. A busy minute of drawing stays well under. */
export const MAX_STEPS = 400;
export const MAX_POINTS = 6000;
/** Fills are slow to draw, so there are fewer of them. */
export const MAX_FILLS = 60;
/** Points in one message from a phone, which keeps it under the hub's MAX_MESSAGE_LENGTH. */
export const POINTS_PER_MESSAGE = 90;

/** One step of a sketch: a line (x, y, x, y… in `p`) or a fill. */
export type SketchStep =
  | { k: 'line'; c: string; w: number; p: number[] }
  | { k: 'fill'; c: string; x: number; y: number };

/** Part of a sketch, from the game. Pieces come in order, and piece 0 starts it afresh. */
export interface SketchMessage {
  t: 'sketch';
  id: string;
  piece: number;
  of: number;
  steps: SketchStep[];
}

// From the artist's phone. `id` is the sketch's, and `n` is the step's index in it, so a message out
// of step is ignored.
export type LineMessage = { t: 'line'; id: string; n: number; c: string; w: number; p: number[] };
/** More points for the last line. */
export type MoreMessage = { t: 'more'; id: string; n: number; p: number[] };
export type FillMessage = {
  t: 'fill';
  id: string;
  n: number;
  c: string;
  x: number;
  y: number;
};
/** Undo back to the first `n` steps. */
export type UndoMessage = { t: 'undo'; id: string; n: number };
