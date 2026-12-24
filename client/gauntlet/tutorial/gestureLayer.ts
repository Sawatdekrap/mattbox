/** Draws gestures (see gestures.ts) in an SVG, in the same style for every tutorial. */
import { svgEl, svgShapes } from '../common';
import type { GestureFrame, HandPose, Point } from './gestures';
import { HAND } from './hand';
import './gestures.css';

const TOUCH_R = 17;
const HELD_R = 34;
const RIPPLE_R = 58;

// The pinching hand, from its own bottom right corner. Its thumb and finger swing from their bases.
interface Digit {
  base: Point;
  length: number;
  /** Which way it points, in degrees, when the two are together and when they're wide open. */
  closed: number;
  open: number;
}
const FINGER: Digit = { base: [30, 22], length: 66, closed: -152, open: -92 };
const THUMB: Digit = { base: [14, 54], length: 62, closed: -132, open: -178 };
/** The point halfway between the tips when they're together, which goes on the target. */
const PINCH_MIDDLE: Point = [-28, 0];
const FIST = `<rect x="4" y="14" width="64" height="72" rx="28"/>
  <circle cx="46" cy="22" r="14"/><circle cx="61" cy="33" r="14"/><circle cx="67" cy="50" r="13"/>`;
const FIST_CREASES = '<path class="crease" d="M40 32 L45 42 M54 43 L57 52"/>';
const FIST_CUFF =
  '<rect class="cuff" x="28" y="82" width="48" height="22" rx="7" transform="rotate(-24 52 93)"/>';

function tipOf(digit: Digit, open: number): Point {
  const angle = ((digit.closed + (digit.open - digit.closed) * open) * Math.PI) / 180;
  return [
    digit.base[0] + Math.cos(angle) * digit.length,
    digit.base[1] + Math.sin(angle) * digit.length,
  ];
}

const line = (points: readonly Point[]) =>
  'M' + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L');

const HAND_SIZE = 1;
/** A pressed finger is further from you, so the hand shrinks a little towards its tip. */
const PRESS_SHRINK = 0.16;

function drawHand({ at, press, side, opacity }: HandPose): SVGGElement {
  const size = HAND_SIZE * (1 - PRESS_SHRINK * press);
  const group = svgEl('g', {
    class: 'tut-glove',
    transform: `translate(${at[0]} ${at[1]}) scale(${side === 'left' ? -size : size} ${size})`,
    opacity,
  });
  group.append(...svgShapes(HAND));
  return group;
}

function drawTouch(at: Point, held?: number): SVGGElement {
  const group = svgEl('g', { class: 'tut-touch', transform: `translate(${at[0]} ${at[1]})` });
  group.append(svgEl('circle', { class: 'disc', r: TOUCH_R }));
  if (held !== undefined) {
    const round = 2 * Math.PI * HELD_R;
    group.append(
      svgEl('circle', { class: 'held-track', r: HELD_R }),
      svgEl('circle', {
        class: 'held',
        r: HELD_R,
        'stroke-dasharray': `${round * held} ${round}`,
        transform: 'rotate(-90)',
      })
    );
  }
  return group;
}

function drawTrail({ points, opacity, arrow }: GestureFrame['trails'][number]): SVGGElement {
  const group = svgEl('g', { class: 'tut-trail', opacity });
  const d = line(points);
  group.append(svgEl('path', { class: 'edge', d }), svgEl('path', { class: 'core', d }));
  const tip = points.at(-1)!;
  // Points the way it has been going over the last stretch, so a wobbly path doesn't jitter it.
  const from = points.reduce<Point | null>(
    (last, point) => (Math.hypot(tip[0] - point[0], tip[1] - point[1]) > 8 ? point : last),
    null
  );
  if (arrow && from) {
    const angle = (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / Math.PI;
    group.append(
      svgEl('path', {
        class: 'head',
        d: 'M20 -15 L42 0 L20 15 Z',
        transform: `translate(${tip[0]} ${tip[1]}) rotate(${angle})`,
      })
    );
  }
  return group;
}

function drawPinch(pose: NonNullable<GestureFrame['pinch']>): SVGElement[] {
  const size = HAND_SIZE * (1 - (PRESS_SHRINK / 2) * pose.press);
  const back = 14 * (1 - pose.press);
  const [x, y] = [
    pose.at[0] - PINCH_MIDDLE[0] * size + back,
    pose.at[1] - PINCH_MIDDLE[1] * size + back,
  ];
  const tips = [tipOf(THUMB, pose.open), tipOf(FINGER, pose.open)];
  const digits = [line([THUMB.base, tips[0]]), line([FINGER.base, tips[1]])];
  const group = svgEl('g', {
    class: 'tut-glove',
    transform: `translate(${x} ${y}) scale(${size})`,
    opacity: pose.opacity,
  });
  // Every outline goes down before any fill, so the parts read as one hand.
  const outline = svgEl('g', { class: 'outline' });
  outline.append(...svgShapes(FIST), ...digits.map(d => svgEl('path', { class: 'digit', d })));
  const fill = svgEl('g', { class: 'fill' });
  fill.append(...svgShapes(FIST), ...digits.map(d => svgEl('path', { class: 'digit', d })));
  group.append(...svgShapes(FIST_CUFF), outline, fill, ...svgShapes(FIST_CREASES));
  if (pose.press < 0.9) return [group];
  const touches = tips.map(([tx, ty]) => drawTouch([x + tx * size, y + ty * size]));
  return [...touches, group];
}

export interface GestureLayer {
  node: SVGGElement;
  draw(frame: GestureFrame): void;
}

export function gestureLayer(): GestureLayer {
  const node = svgEl('g', { class: 'tut-gesture' });
  return {
    node,
    draw(frame) {
      node.replaceChildren(
        ...frame.trails.map(drawTrail),
        ...frame.ripples.map(({ at, spread }) =>
          svgEl('circle', {
            class: 'tut-tap',
            cx: at[0],
            cy: at[1],
            r: RIPPLE_R * spread,
            opacity: 1 - spread,
          })
        ),
        ...frame.touches.map(({ at, held }) => drawTouch(at, held)),
        ...(frame.pinch ? drawPinch(frame.pinch) : []),
        ...frame.hands.map(drawHand)
      );
    },
  };
}
