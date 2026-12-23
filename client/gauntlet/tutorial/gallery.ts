/**
 * A dev-only page showing every hand gesture tutorials can use, side by side on a loop:
 * /gauntlet/gestures.html. What each acts on is a stand-in, not a real minigame.
 */
import { el, svg, svgEl, svgShapes } from '../common';
import { everyFrame } from '../games/context';
import { gestureLayer } from './gestureLayer';
import {
  along,
  drag,
  easeOut,
  fingerAt,
  frameAt,
  hold,
  pinchAt,
  swipe,
  tap,
  tapFast,
  tapSides,
} from './gestures';
import type { GestureFrame, Point, Touch } from './gestures';
import './gallery.css';

const W = 300;
const H = 330;

interface Demo {
  name: string;
  tells: string;
  games: string;
  /** One time through, including a rest before it repeats. */
  ms: number;
  frame(ms: number): GestureFrame;
  /** Something for the gesture to act on, redrawn each frame. */
  prop(frame: GestureFrame, ms: number): string;
}

const mid: Point = [130, 130];
const wave: Point[] = Array.from({ length: 41 }, (_, index) => {
  const angle = -Math.PI / 2 + (index / 40) * Math.PI * 2;
  return [140 + Math.cos(angle) * 78, 130 + Math.sin(angle) * 70];
});
const button = (lit: boolean) =>
  `<circle class="p-key${lit ? ' lit' : ''}" cx="130" cy="130" r="46"/>`;
const box = (x: number, y: number) =>
  `<rect class="p-slot" x="167" y="67" width="66" height="66" rx="10"/><rect class="p-box" x="${x - 33}" y="${y - 33}" width="66" height="66" rx="10"/>`;
const picture = (size: number) =>
  `<g transform="translate(130 130) scale(${size})"><rect class="p-box" x="-60" y="-60" width="120" height="120" rx="12"/><circle class="p-sun" cx="24" cy="-24" r="14"/><path class="p-hill" d="M-56 44 L-18 -8 L10 26 L28 8 L56 44 Z"/></g>`;
const halves = (frame: GestureFrame) => {
  const on = (side: 'left' | 'right') =>
    frame.hands.some(hand => hand.side === side && hand.press > 0.5) ? ' lit' : '';
  return `<rect class="p-half${on('left')}" x="8" y="8" width="138" height="314" rx="14"/><rect class="p-half${on('right')}" x="154" y="8" width="138" height="314" rx="14"/>`;
};

const BOX_DRAG: Touch = drag<Point>(
  [
    [75, 210],
    [200, 100],
  ],
  800,
  2400
);
const FLICK: Touch = swipe<Point>([200, 130], [70, 130], 800);
const play = (...touches: Touch[]) => ({
  frame: (ms: number) => frameAt(touches, ms),
});

const DEMOS: Demo[] = [
  {
    name: 'Tap',
    tells: 'The finger dips and a ring spreads out',
    games:
      'Zero In, Whack-a-Mole, Quick Draw, Cup Shuffle, Chess Sweep, Dart Wheel, Pizza Maker, keypads',
    ms: 1800,
    ...play(tap(mid, 900)),
    prop: frame => button(frame.touches.length > 0),
  },
  {
    name: 'Tap fast',
    tells: 'Quick dips, with rings overlapping',
    games: 'Candy Jar, Tile Dash',
    ms: 3000,
    ...play(...tapFast(mid, 900, 8)),
    prop: frame => button(frame.touches.length > 0),
  },
  {
    name: 'Tap left and right',
    tells: 'A hand on each side, and the side you tap lights up',
    games: 'Balloon Pump. Goalkeeper uses one hand that changes sides',
    ms: 4000,
    ...play(...tapSides<Point>([82, 170], [218, 170], 900, 6)),
    prop: halves,
  },
  {
    name: 'Hold, then let go',
    tells: 'The finger stays down while a ring fills, then lifts',
    games: 'Red Light',
    ms: 3300,
    ...play(hold(mid, 900, 2500)),
    prop: frame => button(frame.touches.length > 0),
  },
  {
    name: 'Drag and drop',
    tells: 'The finger stays down and leaves a line, with an arrow while it moves',
    games: 'Slice, Pack It',
    ms: 3200,
    ...play(BOX_DRAG),
    prop: (_, ms) => {
      const [x, y] = fingerAt(BOX_DRAG, ms);
      return box(x, y);
    },
  },
  {
    name: 'Draw a shape',
    tells: 'The same as a drag, but the line follows a path',
    games: 'Trace It',
    ms: 4500,
    ...play(drag(wave, 800, 3700)),
    prop: () => `<path class="p-path" d="M${wave.map(point => point.join(' ')).join(' L')} Z"/>`,
  },
  {
    name: 'Swipe',
    tells: 'A quick flick that leaves the screen, and a tail that fades',
    games: 'Birdwatching: looking around, focus ring',
    ms: 1900,
    ...play(FLICK),
    prop: (_, ms) =>
      [0, 1, 2, 3]
        .map(
          index =>
            `<rect class="p-box" x="${30 + index * 130 - easeOut(along(ms, FLICK.down, FLICK.until)) * 130}" y="70" width="110" height="120" rx="12"/>`
        )
        .join(''),
  },
  {
    name: 'Pinch open',
    tells: 'Thumb and finger spread apart, a disc under each',
    games: 'None yet',
    ms: 2650,
    frame: ms => pinchAt(mid, 'open', ms),
    prop: (_, ms) => picture(0.7 + pinchAt(mid, 'open', ms).share * 0.6),
  },
  {
    name: 'Pinch closed',
    tells: 'The same, coming together',
    games: 'None yet',
    ms: 2650,
    frame: ms => pinchAt(mid, 'close', ms),
    prop: (_, ms) => picture(1.3 - pinchAt(mid, 'close', ms).share * 0.6),
  },
];

let clock = 0;
let last = performance.now();
let speed = 1;

const cards = DEMOS.map(demo => {
  const drawing = svg(`<svg viewBox="0 0 ${W} ${H}"></svg>`);
  const prop = svgEl('g');
  const layer = gestureLayer();
  drawing.append(prop, layer.node);
  const card = el(
    'article',
    '',
    drawing,
    el('h2', '', demo.name),
    el('p', '', demo.tells),
    el('small', '', demo.games)
  );
  const draw = () => {
    const ms = clock % demo.ms;
    const frame = demo.frame(ms);
    prop.replaceChildren(...svgShapes(demo.prop(frame, ms)));
    layer.draw(frame);
  };
  return { card, draw };
});

const speeds = [1, 0.5, 0.25, 0].map(value => {
  const control = el('button', 'btn small', value === 0 ? 'Pause' : `${value * 100}% speed`);
  control.addEventListener('click', () => {
    speed = value;
  });
  return control;
});

document.body.className = 'tut-gallery';
document.body.append(
  el('header', '', el('h1', '', 'Tutorial hands'), ...speeds),
  el('main', '', ...cards.map(({ card }) => card))
);
everyFrame(() => {
  const time = performance.now();
  clock += (time - last) * speed;
  last = time;
  for (const { draw } of cards) draw();
});
