/**
 * What each gesture looks like at any moment: where the hands are, what they touch and the marks
 * they leave. Only sums, so gestures can be paused and scrubbed. gestureLayer.ts draws them, and
 * player.ts turns them into real touches on the minigame.
 *
 * Every gesture is told with the same few marks:
 * - A yellow disc under a fingertip means it's touching the screen. No disc, no touch.
 * - A ring that spreads out is a tap landing.
 * - A yellow line is where a touching finger has been, with an arrowhead if it's still going.
 * - A ring that fills up is a finger staying put.
 */
export type Point = readonly [x: number, y: number];
export type Side = 'left' | 'right';

/**
 * One finger going down, maybe moving, and coming up. Places are of type P: points here, but
 * scripts use anchors, which find a place in the running minigame. Times are in ms.
 */
export interface Touch<P = Point> {
  /** `drag` keeps the finger down along the path, and `swipe` flicks from its start to its end. */
  kind: 'tap' | 'hold' | 'drag' | 'swipe';
  path: readonly P[];
  /** When the hand sets out. It gets there REACH_MS later, and waits if it's early. */
  from: number;
  down: number;
  up: number;
  /** When the hand leaves, unless it goes straight on to its next touch. */
  until: number;
  /** The left hand is a mirror image, and reaches in from the bottom left. */
  side: Side;
}

export interface HandPose {
  at: Point;
  /** 0 is lifted, 1 is pressed down. */
  press: number;
  side: Side;
  opacity: number;
}

export interface GestureFrame {
  hands: HandPose[];
  /** A thumb and finger, this far apart: 0 is together, 1 is wide open. */
  pinch?: { at: Point; open: number; press: number; opacity: number };
  /** Where the screen is being touched. `held` fills a ring round it, from 0 to 1. */
  touches: { at: Point; held?: number }[];
  /** Taps that have landed, and how far each has spread, from 0 to 1. */
  ripples: { at: Point; spread: number }[];
  trails: { points: Point[]; opacity: number; arrow: boolean }[];
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** How far ms is from one time to another, from 0 to 1. */
export const along = (ms: number, from: number, to: number): number =>
  clamp01((ms - from) / (to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);
export const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t)];

/** How long a hand takes to reach its first or next touch. */
export const REACH_MS = 600;
const PRESS_MS = 90;
const TAP_MS = 110;
const SWIPE_MS = 320;
const RIPPLE_MS = 500;
const FADE_MS = 200;
/** How long a hand stays after its last touch. */
const LINGER_MS = 500;
/** A drag pauses this long at each end, so it reads as pressing, moving, then letting go. */
const REST_MS = 200;
/** How far back a hand hangs while its finger is up. */
const HOVER = 14;

// ---------------------------------------------------------------- making touches

type Options = Partial<Pick<Touch, 'from' | 'until' | 'side'>>;

function touch<P>(
  kind: Touch['kind'],
  path: readonly P[],
  down: number,
  up: number,
  options: Options
): Touch<P> {
  return {
    kind,
    path,
    from: down - REACH_MS - 200,
    down,
    up,
    until: up + LINGER_MS,
    side: 'right',
    ...options,
  };
}

export const tap = <P>(on: P, at: number, options: Options = {}): Touch<P> =>
  touch('tap', [on], at, at + TAP_MS, options);

/** Quick taps on one place. */
export const tapFast = <P>(
  on: P,
  at: number,
  count: number,
  everyMs = 190,
  options: Options = {}
): Touch<P>[] =>
  Array.from({ length: count }, (_, index) => tap(on, at + index * everyMs, options));

/** Left, right, left, right, with a hand on each side. */
export const tapSides = <P>(
  left: P,
  right: P,
  at: number,
  count: number,
  everyMs = 420
): Touch<P>[] =>
  Array.from({ length: count }, (_, index) =>
    index % 2 === 0
      ? tap(left, at + index * everyMs, { side: 'left' })
      : tap(right, at + index * everyMs)
  );

/** Presses, stays down while a ring fills, then lets go. */
export const hold = <P>(on: P, down: number, up: number, options: Options = {}): Touch<P> =>
  touch('hold', [on], down, up, options);

/** Presses, moves along a path with the finger down, then lets go at the end. */
export const drag = <P>(
  path: readonly P[],
  down: number,
  up: number,
  options: Options = {}
): Touch<P> => touch('drag', path, down, up, options);

/** A flick: quick, and the finger leaves the screen still moving. */
export const swipe = <P>(start: P, end: P, at: number, options: Options = {}): Touch<P> =>
  touch('swipe', [start, end], at, at + SWIPE_MS, options);

// ---------------------------------------------------------------- playing them

/** The part of a path up to a share of its length. */
function pathUpTo(points: readonly Point[], share: number): Point[] {
  const lengths = points
    .slice(1)
    .map((point, index) => Math.hypot(point[0] - points[index][0], point[1] - points[index][1]));
  let left = share * lengths.reduce((total, length) => total + length, 0);
  const out: Point[] = [points[0]];
  for (const [index, length] of lengths.entries()) {
    if (left <= length) {
      out.push(between(points[index], points[index + 1], length === 0 ? 1 : left / length));
      return out;
    }
    out.push(points[index + 1]);
    left -= length;
  }
  return out;
}

/** How far along its path a touch's finger is, from 0 to 1. */
export function shareAt({ kind, down, up }: Touch, ms: number): number {
  if (kind === 'swipe') return along(ms, down, up);
  const rest = Math.min(REST_MS, (up - down) / 5);
  return smooth(along(ms, down + rest, up - rest));
}

/** Where a touch's finger is on the screen, or would be if it isn't down. */
export function fingerAt(on: Touch, ms: number): Point {
  return on.path.length === 1 ? on.path[0] : pathUpTo(on.path, shareAt(on, ms)).at(-1)!;
}

/** From 0, lifted, to 1, pressed, with a quick press and lift at each end. */
const pressAt = ({ down, up }: Touch, ms: number) =>
  Math.min(along(ms, down - PRESS_MS, down), 1 - along(ms, up, up + PRESS_MS));

/** Where a hand is, going from one touch to the next. Null while it's off the screen. */
function handAt(mine: readonly Touch[], ms: number): HandPose | null {
  // It can't set out for a touch before it's done with the last one.
  const starts = mine.map(({ from }, index) =>
    index === 0 ? from : Math.max(from, mine[index - 1].up)
  );
  const index = starts.filter(start => ms >= start).length - 1;
  if (index < 0) return null;
  const now = mine[index];
  const start = starts[index];
  const before = index > 0 && mine[index - 1].until >= start ? mine[index - 1] : null;
  const next = index + 1 < mine.length && starts[index + 1] <= now.until;
  if (ms >= now.until && !next) return null;

  const way = now.side === 'right' ? 1 : -1;
  const first = now.path[0];
  const origin: Point = before ? before.path.at(-1)! : [first[0] + 70 * way, first[1] + 110];
  const there = Math.min(start + REACH_MS, now.down);
  let at =
    ms < now.down ? between(origin, first, easeOut(along(ms, start, there))) : fingerAt(now, ms);
  if (now.kind === 'swipe' && ms >= now.up) {
    // Carries on past where it let go.
    at = between(now.path[0], now.path.at(-1)!, 1 + 0.18 * easeOut(along(ms, now.up, now.until)));
  }
  const press = pressAt(now, ms);
  const lift = HOVER * (1 - press);
  const fadeIn = before ? 1 : along(ms, start, start + FADE_MS);
  const fadeOut = next ? 1 : 1 - along(ms, now.until - FADE_MS, now.until);
  return {
    at: [at[0] + lift * way, at[1] + lift],
    press,
    side: now.side,
    opacity: Math.min(fadeIn, fadeOut),
  };
}

function trailOf(on: Touch, ms: number): GestureFrame['trails'] {
  if (ms < on.down || ms >= on.until) return [];
  const share = shareAt(on, ms);
  const opacity = 1 - along(ms, on.up + 100, on.until);
  if (on.kind === 'drag') {
    return [{ points: pathUpTo(on.path, share), opacity, arrow: share > 0.05 && share < 1 }];
  }
  if (on.kind !== 'swipe') return [];
  // The tail catches up with the finger once it's let go.
  const [start, end] = on.path;
  const tail = between(start, end, easeOut(along(ms, on.up, on.until)));
  return [{ points: [tail, between(start, end, share)], opacity, arrow: true }];
}

/** The moment a touch's ring spreads out: on landing, or for a hold, on letting go. */
function rippleOf(on: Touch, ms: number): GestureFrame['ripples'] {
  const at = on.kind === 'hold' ? on.up : on.down;
  if (on.kind === 'swipe' || ms < at || ms >= at + RIPPLE_MS) return [];
  return [{ at: on.path[0], spread: easeOut((ms - at) / RIPPLE_MS) }];
}

/** Everything a list of touches, in order, puts on the screen at one moment. */
export function frameAt(touches: readonly Touch[], ms: number): GestureFrame {
  const sides: Side[] = ['left', 'right'];
  return {
    hands: sides.flatMap(
      side =>
        handAt(
          touches.filter(on => on.side === side),
          ms
        ) ?? []
    ),
    touches: touches
      .filter(on => ms >= on.down && ms < on.up)
      .map(on => ({
        at: fingerAt(on, ms),
        ...(on.kind === 'hold' && { held: along(ms, on.down, on.up) }),
      })),
    ripples: touches.flatMap(on => rippleOf(on, ms)),
    trails: touches.flatMap(on => trailOf(on, ms)),
  };
}

/**
 * A thumb and finger, spreading apart to zoom in or closing to zoom out. No minigame needs it yet,
 * so only the gallery uses it: scripts can't pinch until player.ts sends two touches for it.
 */
export function pinchAt(
  at: Point,
  way: 'open' | 'close',
  ms: number
): GestureFrame & { share: number } {
  const [down, go, there, up, end] = [500, 700, 1600, 1850, 2450];
  const share = smooth(along(ms, go, there));
  const press = Math.min(along(ms, down - PRESS_MS, down), 1 - along(ms, up, up + PRESS_MS));
  const opacity = Math.min(along(ms, 0, FADE_MS), 1 - along(ms, end - FADE_MS, end));
  const open = mix(0.12, 1, way === 'open' ? share : 1 - share);
  return {
    hands: [],
    touches: [],
    ripples: [],
    trails: [],
    pinch: { at, open, press, opacity },
    share,
  };
}
