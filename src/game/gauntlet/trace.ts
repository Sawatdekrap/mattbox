/**
 * Trace It: a shape's outline shows in a square, and vanishes the moment a finger touches down.
 * Players draw it from memory in one stroke, at the same place and size. The furthest off loses.
 * Like minigames.ts, this must stay free of Node and DOM APIs: the server and the big screen may
 * import it too.
 */
import { HARD_FROM_LEVEL, isHard, MINIGAMES, seededRandom } from './minigames';
import type { Point } from './minigames';

export type TraceKind =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'heart'
  | 'zigzag'
  | 'star'
  | 'spiral'
  | 'wave'
  | 'bolt'
  | 'house'
  | 'blob';

/** Shapes anyone can hold in their head at a glance. */
export const SIMPLE_KINDS: readonly TraceKind[] = [
  'circle',
  'square',
  'triangle',
  'heart',
  'zigzag',
];
/** Shapes with more corners and curves to remember. */
export const COMPLEX_KINDS: readonly TraceKind[] = [
  'star',
  'spiral',
  'wave',
  'bolt',
  'house',
  'blob',
];

export interface TracePlan {
  kind: TraceKind;
  /** The outline, as a polyline in a 100 × 100 box. */
  shape: Point[];
  /** True when the last point joins back up to the first. */
  closed: boolean;
}

/** Fewer points than this isn't a drawing, so it scores the worst. */
export const MIN_DRAWING_POINTS = 4;
/** How many points along the shape and along the drawing the score compares. */
const SAMPLES = 120;
/** The space kept clear between the shape and the edge of the box. */
const EDGE = 6;

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
const TURN = Math.PI * 2;

/** Points around a loop, given each one's angle as a share of a turn. */
function loop(count: number, at: (turn: number) => Point): Point[] {
  return Array.from({ length: count }, (_, index) => at(index / count));
}

/** A regular polygon with its first corner at the top. */
function polygon(corners: number): Point[] {
  return loop(corners, t => [Math.sin(t * TURN), -Math.cos(t * TURN)]);
}

/** A star-shaped blob: its radius rises and falls smoothly between a few random bumps. */
function blob(random: () => number): Point[] {
  const bumps = 6 + Math.floor(random() * 4);
  const radii = Array.from({ length: bumps }, () => 0.55 + random() * 0.45);
  return loop(48, t => {
    const along = t * bumps;
    const index = Math.floor(along);
    // Cosine easing between neighbouring bumps keeps the outline round, with no kinks.
    const ease = (1 - Math.cos((along - index) * Math.PI)) / 2;
    const radius = radii[index] + (radii[(index + 1) % bumps] - radii[index]) * ease;
    return [Math.sin(t * TURN) * radius, -Math.cos(t * TURN) * radius];
  });
}

/** An arc of a circle, from one angle to another in degrees, both ends included. */
function arc(cx: number, cy: number, radius: number, from: number, to: number, count: number) {
  return Array.from({ length: count + 1 }, (_, index): Point => {
    const angle = ((from + ((to - from) * index) / count) * Math.PI) / 180;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });
}

/** Each shape roughly in a -1 to 1 box, before it's turned, sized and placed. */
export function rawShape(
  kind: TraceKind,
  random: () => number
): { points: Point[]; closed: boolean } {
  switch (kind) {
    case 'circle': {
      return { points: polygon(48), closed: true };
    }
    case 'square': {
      return {
        points: [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ],
        closed: true,
      };
    }
    case 'triangle': {
      return { points: polygon(3), closed: true };
    }
    case 'heart': {
      const points = loop(48, t => {
        const angle = t * TURN;
        const x = 16 * Math.sin(angle) ** 3;
        const y = 13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle);
        return [x / 16, -(y - Math.cos(4 * angle)) / 16];
      });
      return { points, closed: true };
    }
    case 'zigzag': {
      const peaks = 3 + Math.floor(random() * 3);
      const points = Array.from(
        { length: peaks + 1 },
        (_, index): Point => [-1 + (2 * index) / peaks, index % 2 ? -0.75 : 0.75]
      );
      return { points, closed: false };
    }
    case 'star': {
      const points = loop(10, t => {
        const radius = Math.round(t * 10) % 2 ? 0.42 : 1;
        return [Math.sin(t * TURN) * radius, -Math.cos(t * TURN) * radius];
      });
      return { points, closed: true };
    }
    case 'spiral': {
      const turns = 2 + random() * 0.5;
      const points = Array.from({ length: 73 }, (_, index): Point => {
        const t = index / 72;
        const radius = 0.08 + 0.92 * t;
        return [Math.cos(t * turns * TURN) * radius, Math.sin(t * turns * TURN) * radius];
      });
      return { points, closed: false };
    }
    case 'wave': {
      // An S: round the top half one way, then the bottom half the other.
      const top = arc(0, -0.5, 0.5, -20, -270, 24);
      const bottom = arc(0, 0.5, 0.5, -90, 160, 24).slice(1);
      // Stretched sideways, so it fills more of the box.
      const points = [...top, ...bottom].map(([x, y]): Point => [x * 1.4, y]);
      return { points, closed: false };
    }
    case 'bolt': {
      const points: Point[] = [
        [0.05, -1],
        [-0.75, 0.15],
        [-0.1, 0.15],
        [-0.45, 1],
        [0.75, -0.25],
        [0.1, -0.25],
        [0.6, -1],
      ];
      return { points, closed: true };
    }
    case 'house': {
      const points: Point[] = [
        [-0.9, 0.9],
        [-0.9, -0.1],
        [0, -0.9],
        [0.45, -0.5],
        [0.45, -0.85],
        [0.7, -0.85],
        [0.7, -0.28],
        [0.9, -0.1],
        [0.9, 0.9],
      ];
      return { points, closed: true };
    }
    case 'blob': {
      return { points: blob(random), closed: true };
    }
  }
}

/** Turns the points about the middle, and mirrors them first if asked. */
function turned(points: readonly Point[], degrees: number, mirror: boolean): Point[] {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return points.map(([rawX, y]): Point => {
    const x = mirror ? -rawX : rawX;
    return [x * cos - y * sin, x * sin + y * cos];
  });
}

/** Scales the points so the longer side of their box is `size`, centred on (cx, cy). */
export function fitted(points: readonly Point[], size: number, cx: number, cy: number): Point[] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const scale = size / Math.max(right - left, bottom - top);
  const [midX, midY] = [(left + right) / 2, (top + bottom) / 2];
  return points.map(
    ([x, y]): Point => [round2(cx + (x - midX) * scale), round2(cy + (y - midY) * scale)]
  );
}

/** Which kind of shape: simple ones early on, more complex ones mixed in from level 2, only complex when hard. */
function pickKind(random: () => number, level: number): TraceKind {
  const complexChance = isHard(level) ? 1 : Math.max(0, Math.min(0.75, (level - 1) * 0.25));
  const kinds = random() < complexChance ? COMPLEX_KINDS : SIMPLE_KINDS;
  return kinds[Math.floor(random() * kinds.length)];
}

/**
 * Where the shape goes and how big it is. It always covers most of the box. Level 0 is dead centre.
 * Easy levels after that shrink it a touch and nudge it about. Hard levels show it a little smaller
 * again, pushed out towards an edge.
 */
function placement(random: () => number, level: number): { size: number; cx: number; cy: number } {
  if (!isHard(level)) {
    const size = 84 - Math.min(6, 1.5 * level) * random();
    const reach = Math.min(50 - EDGE - size / 2, 3 * level);
    return { size, cx: 50 + (random() * 2 - 1) * reach, cy: 50 + (random() * 2 - 1) * reach };
  }
  const largest = Math.max(74, 78 - (level - HARD_FROM_LEVEL));
  const size = largest - random() * 4;
  const reach = 50 - EDGE - size / 2;
  const angle = random() * TURN;
  const distance = reach * (0.6 + random() * 0.4);
  return { size, cx: 50 + Math.cos(angle) * distance, cy: 50 + Math.sin(angle) * distance };
}

/** How far the shape may be turned, in degrees either way. Level 0 shows shapes upright. */
function tiltFor(level: number): number {
  return isHard(level) ? 180 : Math.min(40, 12 * level);
}

/**
 * A shape to trace, as a polyline in the 100 × 100 box. Easy levels use simple shapes (a circle,
 * square, triangle, heart or zigzag), upright and centred at first, then turned and nudged about.
 * From level 2 complex shapes (a star, spiral, S-curve, lightning bolt, house or blob) come in
 * more and more often. From HARD_FROM_LEVEL every shape is complex, turned any way, maybe
 * mirrored, and shown a little smaller and off-centre.
 */
export function tracePlan(seed: number, level: number): TracePlan {
  const random = seededRandom(seed);
  const kind = pickKind(random, level);
  const { points, closed } = rawShape(kind, random);
  const tilt = tiltFor(level);
  const degrees = (random() * 2 - 1) * tilt;
  const mirror = isHard(level) && random() < 0.5;
  const { size, cx, cy } = placement(random, level);
  return { kind, shape: fitted(turned(points, degrees, mirror), size, cx, cy), closed };
}

// ---------------------------------------------------------------- scoring

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The segments of a polyline, with the closing one if it's closed. */
function segments(points: readonly Point[], closed: boolean): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (let index = 1; index < points.length; index += 1)
    out.push([points[index - 1], points[index]]);
  if (closed && points.length > 2) out.push([points.at(-1)!, points[0]]);
  return out;
}

/** The distance from a point to the nearest spot on a segment. */
function toSegment(point: Point, [a, b]: [Point, Point]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  if (length === 0) return distance(point, a);
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length));
  return distance(point, [a[0] + dx * t, a[1] + dy * t]);
}

/** The distance from a point to the nearest spot on any of the segments. */
function toPolyline(point: Point, parts: readonly [Point, Point][]): number {
  let nearest = Infinity;
  for (const part of parts) nearest = Math.min(nearest, toSegment(point, part));
  return nearest;
}

/** Points spread evenly along a polyline by distance, so dense and sparse stretches count alike. */
export function resample(points: readonly Point[], closed: boolean, count: number): Point[] {
  const parts = segments(points, closed);
  const total = parts.reduce((sum, [a, b]) => sum + distance(a, b), 0);
  if (parts.length === 0 || total === 0) return Array.from({ length: count }, () => points[0]);
  // A closed loop's last sample would land back on its first, so space them a step shorter.
  const step = total / (closed ? count : count - 1);
  const out: Point[] = [];
  let travelled = 0;
  let part = 0;
  for (let index = 0; index < count; index += 1) {
    const goal = Math.min(total, index * step);
    while (part < parts.length - 1 && travelled + distance(...parts[part]) < goal) {
      travelled += distance(...parts[part]);
      part += 1;
    }
    const [a, b] = parts[part];
    const length = distance(a, b);
    const t = length === 0 ? 0 : Math.min(1, (goal - travelled) / length);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** The diagonal of the box around the points. */
export function diagonal(points: readonly Point[]): number {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/**
 * How far a drawing is from the shape: the average distance between them, as a percentage of the
 * shape's size (its box's diagonal), to one decimal and at most MINIGAMES.trace.worst. It's
 * measured both ways, from points along the drawing to the shape and from points along the shape
 * to the drawing, and the worse way counts. Averaging the two would halve the cost of drawing only
 * half the shape, or of a scribble over the whole box, since one way round each is spot on. Each
 * average is a root mean square, so a big miss in one place costs more than being a little off all
 * the way round. A drawing of fewer than MIN_DRAWING_POINTS points scores the worst.
 */
export function traceScore(
  shape: readonly Point[],
  closed: boolean,
  drawing: readonly Point[]
): number {
  const worst = MINIGAMES.trace.worst;
  const size = diagonal(shape);
  if (drawing.length < MIN_DRAWING_POINTS || size === 0) return worst;
  const shapeParts = segments(shape, closed);
  const drawingParts = segments(drawing, false);
  const away = (from: readonly Point[], parts: readonly [Point, Point][]) => {
    let squares = 0;
    for (const point of from) squares += toPolyline(point, parts) ** 2;
    return Math.sqrt(squares / from.length);
  };
  const drawingToShape = away(resample(drawing, false, SAMPLES), shapeParts);
  const shapeToDrawing = away(resample(shape, closed, SAMPLES), drawingParts);
  return Math.min(worst, round1((Math.max(drawingToShape, shapeToDrawing) / size) * 100));
}

/** The nearest spot on a polyline to a point, for drawing how far off a drawing was. */
export function nearestOn(point: Point, points: readonly Point[], closed: boolean): Point {
  let best: Point = points[0];
  let bestDistance = Infinity;
  for (const [a, b] of segments(points, closed)) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = dx * dx + dy * dy;
    const t =
      length === 0
        ? 0
        : Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length));
    const spot: Point = [a[0] + dx * t, a[1] + dy * t];
    const away = distance(point, spot);
    if (away < bestDistance) [best, bestDistance] = [spot, away];
  }
  return best;
}

/**
 * Thins a drawing down to at most `max` points, keeping its shape (Ramer–Douglas–Peucker, ranked):
 * every point gets a weight, how far it sticks out from the line between the points kept around
 * it, and the heaviest ones stay. The ends always stay, and the order never changes.
 */
export function thinPath(points: readonly Point[], max: number): Point[] {
  if (points.length <= max) return [...points];
  if (max < 2) return points.slice(0, Math.max(0, max));
  const last = points.length - 1;
  const weight = Array.from({ length: points.length }, () => -1);
  weight[0] = Infinity;
  weight[last] = Infinity;
  const stack: [number, number, number][] = [[0, last, Infinity]];
  while (stack.length > 0) {
    const [from, to, cap] = stack.pop()!;
    if (to - from < 2) continue;
    let furthest = from + 1;
    let furthestDistance = -1;
    for (let index = from + 1; index < to; index += 1) {
      const away = toSegment(points[index], [points[from], points[to]]);
      if (away > furthestDistance) [furthest, furthestDistance] = [index, away];
    }
    // A point never outweighs the one that split its stretch, so the heaviest always nest.
    const value = Math.min(cap, furthestDistance);
    weight[furthest] = value;
    stack.push([from, furthest, value], [furthest, to, value]);
  }
  const keep = points
    .map((_, index) => index)
    .sort((a, b) => weight[b] - weight[a] || a - b)
    .slice(0, max)
    .sort((a, b) => a - b);
  return keep.map(index => points[index]);
}
