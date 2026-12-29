// One player's sketch, built up from what their phone sends while they draw. Phones are untrusted,
// so every step is checked and the whole thing is capped.
import type { SketchStep } from './shared';
import {
  BRUSHES,
  MAX_FILLS,
  MAX_POINTS,
  MAX_STEPS,
  PAD_HEIGHT,
  PAD_WIDTH,
  POINTS_PER_MESSAGE,
} from './shared';

const COLOR = /^#[0-9a-f]{6}$/;

const clamp = (value: number, max: number): number =>
  Math.min(max - 1, Math.max(0, Math.round(value)));

/** Pairs of points from a message, kept on the pad, or undefined if it isn't a list of them. */
function cleanPoints(input: unknown): number[] | undefined {
  if (!Array.isArray(input) || input.length < 2 || input.length % 2) return undefined;
  if (input.length > POINTS_PER_MESSAGE * 2) return undefined;
  if (!input.every(value => typeof value === 'number' && Number.isFinite(value))) return undefined;
  return (input as number[]).map((value, i) => clamp(value, i % 2 ? PAD_HEIGHT : PAD_WIDTH));
}

export class Sketch {
  readonly steps: SketchStep[] = [];
  private points = 0;
  private fills = 0;

  /**
   * Starts a line as step `n`. Steps only ever go on the end, so a message that's out of step (sent
   * before a reconnect, say) does nothing.
   */
  line(n: unknown, color: unknown, brush: unknown, input: unknown): boolean {
    const p = cleanPoints(input);
    if (!p || !this.canAdd(n, color) || typeof brush !== 'number') return false;
    if (!Number.isInteger(brush) || brush < 0 || brush >= BRUSHES.length) return false;
    if (this.points + p.length / 2 > MAX_POINTS) return false;
    this.points += p.length / 2;
    this.steps.push({ k: 'line', c: color as string, w: brush, p });
    return true;
  }

  /** Carries on with the last line, which must be step `n`. */
  more(n: unknown, input: unknown): boolean {
    const p = cleanPoints(input);
    const last = this.steps.at(-1);
    if (!p || n !== this.steps.length - 1 || last?.k !== 'line') return false;
    if (this.points + p.length / 2 > MAX_POINTS) return false;
    this.points += p.length / 2;
    last.p.push(...p);
    return true;
  }

  fill(n: unknown, color: unknown, x: unknown, y: unknown): boolean {
    const p = cleanPoints([x, y]);
    if (!p || !this.canAdd(n, color) || this.fills >= MAX_FILLS) return false;
    this.fills += 1;
    this.steps.push({ k: 'fill', c: color as string, x: p[0], y: p[1] });
    return true;
  }

  /** Undoes back to the first `n` steps. 0 clears the pad. */
  undoTo(n: unknown): boolean {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= this.steps.length) {
      return false;
    }
    for (const step of this.steps.splice(n)) {
      if (step.k === 'line') this.points -= step.p.length / 2;
      else this.fills -= 1;
    }
    return true;
  }

  private canAdd(n: unknown, color: unknown): boolean {
    return (
      n === this.steps.length && n < MAX_STEPS && typeof color === 'string' && COLOR.test(color)
    );
  }
}

/** Numbers in one message to a page. Data channels are only dependable up to about 16 KB. */
const NUMBERS_PER_PIECE = 1800;

/** Splits a sketch into pieces small enough to send. A long line carries on in the next piece. */
export function piecesOf(steps: readonly SketchStep[]): SketchStep[][] {
  const pieces: SketchStep[][] = [[]];
  let room = NUMBERS_PER_PIECE;
  const add = (step: SketchStep, size: number) => {
    if (size > room && pieces.at(-1)!.length) {
      pieces.push([]);
      room = NUMBERS_PER_PIECE;
    }
    pieces.at(-1)!.push(step);
    room -= size;
  };
  for (const step of steps) {
    if (step.k === 'fill') {
      add(step, 12);
      continue;
    }
    const most = NUMBERS_PER_PIECE - 100;
    // Each part starts on the last point of the one before, so the line has no gap.
    for (let from = 0; from === 0 || from < step.p.length - 2; from += most - 2) {
      const p = step.p.slice(from, from + most);
      add({ ...step, p }, p.length + 12);
    }
  }
  return pieces;
}
