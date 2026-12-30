import {
  ballAt,
  headingAt,
  isSaveStreak,
  keeperPlan,
  moveKeeper,
  resolveTo,
  slotX,
  startKeeper,
  STRIKER_X,
} from '../../../src/game/gauntlet/keeper';
import type { KeeperPlan, KeeperShot, ShotOutcome, Slot } from '../../../src/game/gauntlet/keeper';
import { formatScore, isHard } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { burst, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './keeper.css';

/** How far apart the slots are on the goal line, in scene units (the scene is 100 across). */
const SLOT_W = 27;
/** The goal's height at the goal line, in scene units. */
const GOAL_H = 38;
/** The posts stand this far out from the middle, in goal units. */
const POST_X = 1.5;
/** A ball's radius on the goal line, in scene units. */
const BALL_R = 6;
/** How much smaller things look at the strikers' feet (depth 1) than on the goal line. */
const FAR_SCALE = 0.34;
const PERSPECTIVE = 1 / FAR_SCALE - 1;
/** How far back the pitch runs before the stands, in depths. */
const PITCH_END = 2.6;
/** A striker winds up this long before the ball leaves their boot. */
const WIND_MS = 260;
/** How long the keeper takes to dive across one slot. */
const DIVE_MS = 110;
/** The keeper's drawing is scaled by this. */
const KEEPER_SCALE = 0.5;
/** The strikers' drawings are scaled by this. */
const STRIKER_SCALE = 0.4;
const STRIKER_KITS = ['var(--sky)', 'var(--hot)', 'var(--lilac)'];
const STREAK_WORDS = ['WALL!', 'SAFE HANDS!', 'UNBEATABLE!', 'BRICK WALL!', 'SUPERSTAR!'];
const SAVE_WORDS = ['SAVE!', 'DENIED!', 'NOPE!', 'PARRIED!', 'NOT TODAY!', 'STOPPED!'];

/** A football, radius 10: white leather, a black patch in the middle and part-patches round the rim. */
const BALL_ART = `<circle class="kp-leather" r="10"/>
  <path class="kp-patch" d="M0 -4.2 L4 -1.3 L2.5 3.4 H-2.5 L-4 -1.3 Z"/>
  <path class="kp-seam" d="M0 -4.2 V-9.9 M4 -1.3 L9.4 -3.1 M2.5 3.4 L5.8 7.9 M-2.5 3.4 L-5.8 7.9 M-4 -1.3 L-9.4 -3.1"/>
  <path class="kp-patch" d="M-3.2 -9.5 L0 -9.9 L3.2 -9.5 L2.2 -7.6 H-2.2 Z"/>
  <path class="kp-patch" d="M9.9 -0.5 L9.2 3.6 L7.3 5.9 L6.6 3.2 L7.8 0.4 Z"/>
  <path class="kp-patch" d="M-9.9 -0.5 L-9.2 3.6 L-7.3 5.9 L-6.6 3.2 L-7.8 0.4 Z"/>
  <path class="kp-patch" d="M-2.6 9.6 L2.6 9.6 L1.8 8.2 H-1.8 Z"/>
  <path class="kp-gleam" d="M-6.5 -5.5 A8.5 8.5 0 0 1 -1 -8.4"/>
  <circle class="kp-rim" r="10"/>`;

/**
 * The keeper seen from behind, feet at 0,0 and about 68 tall: bright shirt with a big 1 on the
 * back, gloves up and ready.
 */
const KEEPER_ART = `<ellipse class="kp-k-shadow" cx="0" cy="0" rx="20" ry="4"/>
  <g class="kp-body">
    <rect class="kp-k-sock" x="-9" y="-22" width="6.5" height="19" rx="2"/>
    <rect class="kp-k-sock" x="2.5" y="-22" width="6.5" height="19" rx="2"/>
    <path class="kp-k-sockband" d="M-9 -15 H-2.5 M2.5 -15 H9"/>
    <path class="kp-k-boot" d="M-10.5 -4 H-1.5 V0.5 H-10.5 Q-12 -2 -10.5 -4 Z M1.5 -4 H10.5 Q12 -2 10.5 0.5 H1.5 Z"/>
    <path class="kp-k-shorts" d="M-12 -33 H12 L12.5 -20 H1.5 L0 -24 L-1.5 -20 H-12.5 Z"/>
    <g class="kp-arm l"><path class="kp-k-sleeve" d="M-10 -49 L-21 -62"/><g class="kp-glove" transform="translate(-23 -65)"><rect x="-6.5" y="-7.5" width="13" height="15" rx="5"/><path d="M-3 -7.5 V-2 M0.5 -7.5 V-1.5 M4 -7.5 V-2"/><rect class="kp-cuff" x="-6" y="5" width="12" height="4.5" rx="1.5"/></g></g>
    <g class="kp-arm r"><path class="kp-k-sleeve" d="M10 -49 L21 -62"/><g class="kp-glove" transform="translate(23 -65)"><rect x="-6.5" y="-7.5" width="13" height="15" rx="5"/><path d="M-4 -7.5 V-2 M-0.5 -7.5 V-1.5 M3 -7.5 V-2"/><rect class="kp-cuff" x="-6" y="5" width="12" height="4.5" rx="1.5"/></g></g>
    <path class="kp-k-shirt" d="M-8 -53 Q0 -55 8 -53 L13.5 -49 L12.5 -31 Q0 -29 -12.5 -31 L-13.5 -49 Z"/>
    <path class="kp-k-stripe" d="M-13 -40 H13"/>
    <text class="kp-k-num" x="0" y="-34.5">1</text>
    <rect class="kp-k-skin" x="-2.5" y="-56" width="5" height="4"/>
    <circle class="kp-k-ear" cx="-6.8" cy="-60" r="2"/><circle class="kp-k-ear" cx="6.8" cy="-60" r="2"/>
    <circle class="kp-k-hair" cx="0" cy="-61.5" r="7"/>
    <path class="kp-k-hairline" d="M-4 -66 Q0 -64 3 -67 M-3 -58 Q0 -57 3 -58"/>
  </g>`;

/** A striker facing us, feet at 0,0 and about 42 tall. Their right leg (on our left) kicks. */
const STRIKER_ART = `<ellipse class="kp-s-shadow" cx="0" cy="0" rx="10" ry="2.4"/>
  <g class="kp-s-body">
    <rect class="kp-s-leg" x="1.3" y="-15" width="4" height="14" rx="1.6"/>
    <path class="kp-s-boot" d="M1 -2 H6.5 Q7.5 0 6 0.8 H1 Z"/>
    <g class="kp-s-kick">
      <rect class="kp-s-leg" x="-5.3" y="-15" width="4" height="14" rx="1.6"/>
      <path class="kp-s-boot" d="M-1 -2 H-6.5 Q-7.5 0 -6 0.8 H-1 Z"/>
    </g>
    <rect class="kp-s-shorts" x="-6.5" y="-19" width="13" height="6" rx="1.5"/>
    <path class="kp-s-arm" d="M-6.5 -29 L-10.5 -20 M6.5 -29 L10.5 -20"/>
    <path class="kp-s-shirt" d="M-6.5 -31 H6.5 L7.5 -27 L6 -18 H-6 L-7.5 -27 Z"/>
    <circle class="kp-s-head" cy="-36" r="5.6"/>
    <path class="kp-s-hair" d="M-5.6 -37 Q-5.4 -43 0 -42.6 Q5.4 -43 5.6 -37 Q1 -40 -5.6 -37 Z"/>
    <circle class="kp-s-eye" cx="-2" cy="-36" r="0.9"/><circle class="kp-s-eye" cx="2" cy="-36" r="0.9"/>
    <path class="kp-s-mouth" d="M-1.6 -33.2 Q0 -32.2 1.6 -33.2"/>
  </g>
  <path class="kp-s-pow" d="M0 -4 L2 -1 L5.5 -2 L3 1 L5 4 L1 2.5 L-1 6 L-1.5 2 L-5.5 3 L-3 0 L-5 -3 L-1 -1.5 Z" transform="translate(-6 -2)"/>`;

const f = (value: number) => value.toFixed(2);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
/** How big things look at a depth, from 1 on the goal line to FAR_SCALE at the strikers. */
const scaleAt = (depth: number) => 1 / (1 + depth * PERSPECTIVE);
let netIds = 0;
const POSES = ['punch', 'beaten', 'bonk-l', 'bonk-r', 'cheer'];

/** Plays one of the keeper's poses, dropping the others first, since whichever is later in the CSS wins. */
function pose(body: Element, name: string): void {
  body.classList.remove(...POSES);
  replay(body, name);
}

interface Layout {
  height: number;
  /** The goal line, the strikers' feet and the vanishing point, down the screen. */
  goalY: number;
  farY: number;
  vanishY: number;
}

interface Flight {
  shot: KeeperShot;
  index: number;
  node: SVGGElement;
  spin: SVGGElement;
  shadow: SVGEllipseElement;
  trail: SVGPathElement;
  marker: SVGEllipseElement | null;
  kicked: boolean;
  bent: boolean;
}

/**
 * Goalkeeper: we stand in the goal behind the keeper, looking out at three strikers who wind up
 * and blast balls at us. Tap the left or right of the screen to dive a slot that way. A ball that
 * reaches the line where the keeper is gets punched away; anywhere else bulges the net.
 */
export function runKeeper(
  ctx: GameContext,
  plan: KeeperPlan = keeperPlan(ctx.seed, ctx.level)
): RunningGame {
  const hard = isHard(ctx.level);
  netIds += 1;
  const netId = `kp-net-${netIds}`;

  const scene = svg('<svg viewBox="0 0 100 160"></svg>', 'kp-scene');
  const defs = svgShapes(
    `<defs><pattern id="${netId}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="kp-mesh" d="M0 0 H4 M0 0 V4"/></pattern></defs>`
  );
  const pitch = svgEl('g', { class: 'kp-pitch' });
  const markers = svgEl('g');
  const strikersLayer = svgEl('g');
  const shadows = svgEl('g');
  const balls = svgEl('g');
  const frame = svgEl('g', { class: 'kp-frame' });
  // The keeper nests a group for each motion: where they stand, a dive's tilt, the idle bob, then
  // the drawing at its scale, whose body punches, slumps and cheers.
  const keeper = svgEl('g', { class: 'kp-keeper' });
  const tilt = svgEl('g', { class: 'kp-tilt' });
  const bob = svgEl('g', { class: 'kp-bob' });
  const keeperArt = svgEl('g');
  keeperArt.append(...svgShapes(KEEPER_ART));
  bob.append(keeperArt);
  tilt.append(bob);
  keeper.append(tilt);
  const body = keeperArt.querySelector('.kp-body')!;
  const front = svgEl('g');
  const nets = svgEl('g', { class: 'kp-nets' });
  scene.append(...defs, pitch, markers, strikersLayer, shadows, balls, frame, keeper, front, nets);

  const strikers = STRIKER_X.map((_, index) => {
    const node = svgEl('g', { class: 'kp-striker' });
    node.style.setProperty('--kit', STRIKER_KITS[index]);
    const art = svgEl('g', { transform: `scale(${STRIKER_SCALE})` });
    art.append(...svgShapes(STRIKER_ART));
    node.append(art);
    strikersLayer.append(node);
    return node;
  });

  const count = el('b', 'kp-count', '0');
  const need = el('span', 'kp-need', `Need ${ctx.threshold}`);
  const swerve = el('span', 'kp-swerve', 'Swerve!');
  swerve.hidden = !hard;
  const pips = el('div', 'kp-pips');
  for (let index = 0; index < plan.shots.length; index += 1) pips.append(el('i'));
  const hud = el(
    'div',
    'kp-hud',
    count,
    el('div', 'kp-sub', el('span', '', 'saves'), need, swerve),
    pips
  );
  const arrow = (side: 'l' | 'r') =>
    svg(
      `<svg viewBox="-20 -20 40 40"><path d="${side === 'l' ? 'M5 -11 L-7 0 L5 11' : 'M-5 -11 L7 0 L-5 11'}"/></svg>`,
      'kp-arrow'
    );
  const zoneL = el('div', 'kp-zone l', arrow('l'));
  const zoneR = el('div', 'kp-zone r', arrow('r'));
  const ready = el(
    'div',
    'kp-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Tap left or right to dive!')
  );
  const verdict = el('div', 'kp-verdict');
  const call = el('div', 'kp-call');
  const wrap = el('div', 'kp', scene, zoneL, zoneR, hud, call, ready, verdict);
  wrap.classList.toggle('hard', hard);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let layout: Layout = { height: 160, goalY: 133, farY: 55, vanishY: 30 };
  /** Screen pixels per scene unit: the scene is 100 units across the stage. */
  let pxPerUnit = 1;
  let state = startKeeper();
  const flights = new Map<number, Flight>();
  /** The next shot to wind up for, by its place in the plan. Shots wind up in order of kick. */
  const byKick = plan.shots
    .map((shot, index) => ({ shot, index }))
    .sort((a, b) => a.shot.kickAt - b.shot.kickAt);
  let nextWind = 0;
  let started = false;
  let done = false;
  let safe = false;

  // ------------------------------------------------------------ the pitch in perspective

  /** Where a point on the pitch is on screen: `x` across in goal units, `depth` along it. */
  const project = (x: number, depth: number, lift = 0): [number, number, number] => {
    const scale = scaleAt(depth);
    const groundY = layout.vanishY + (layout.goalY - layout.vanishY) * scale;
    return [50 + x * SLOT_W * scale, groundY - lift * GOAL_H * scale, scale];
  };

  const line = (points: [number, number][]) =>
    'M' + points.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L');

  // The crowd's colours and jostle are picked once, so the stands don't change when it refits.
  // eslint-disable-next-line sonarjs/pseudo-random -- only where the crowd sit
  const fans = Array.from({ length: 200 }, () => [Math.random(), Math.random(), Math.random()]);

  /** Grass in mown stripes, the box lines, the stands and the crowd, and the goal around us. */
  const drawPitch = () => {
    const { height, goalY } = layout;
    const parts: string[] = [];
    const [, standY] = project(0, PITCH_END);
    parts.push(`<rect class="kp-stand" x="-5" y="-5" width="110" height="${f(standY + 5)}"/>`);
    const colours = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#fff8ec'];
    let fan = 0;
    for (let row = 0; row < 7; row += 1) {
      const y = standY - 3 - row * 4.2;
      if (y < -4) break;
      for (let x = -2 + (row % 2) * 2.2; x < 104; x += 4.4) {
        const [pick, nudge, size] = fans[fan % fans.length];
        fan += 1;
        const tone = colours[Math.floor(pick * colours.length)];
        parts.push(
          `<circle class="kp-fan" cx="${f(x + nudge)}" cy="${f(y)}" r="${f(1.5 + size * 0.4)}" fill="${tone}"/>`
        );
      }
    }
    parts.push(`<rect class="kp-board" x="-5" y="${f(standY - 2.5)}" width="110" height="3"/>`);
    // Stripes, far to near, then the shade inside the goal.
    const stops = [PITCH_END, 2, 1.5, 1.1, 0.8, 0.55, 0.35, 0.18, 0];
    for (let index = 0; index < stops.length - 1; index += 1) {
      const [, top] = project(0, stops[index]);
      const [, bottom] = project(0, stops[index + 1]);
      parts.push(
        `<rect class="kp-grass ${index % 2 ? 'b' : 'a'}" x="-5" y="${f(top)}" width="110" height="${f(bottom - top + 0.3)}"/>`
      );
    }
    parts.push(
      `<rect class="kp-inside" x="-5" y="${f(goalY)}" width="110" height="${f(height - goalY + 5)}"/>`
    );
    // The six-yard box, the penalty box and its arc.
    const six = 3.75;
    const box = 8.3;
    parts.push(
      `<path class="kp-line" d="${line([project(-six, 0), project(-six, 0.5), project(six, 0.5), project(six, 0)].map(([x, y]) => [x, y]))}"/>`,
      `<path class="kp-line" d="${line([project(-box, 0), project(-box, 1.5), project(box, 1.5), project(box, 0)].map(([x, y]) => [x, y]))}"/>`,
      `<path class="kp-line" d="M-5 ${f(goalY)} H105"/>`
    );
    const arc: [number, number][] = [];
    for (let step = 0; step <= 12; step += 1) {
      const angle = Math.PI * (0.2 + (0.6 * step) / 12);
      arc.push(
        project(Math.cos(angle) * 3.4, 1 + Math.sin(angle) * 1) as unknown as [number, number]
      );
    }
    parts.push(`<path class="kp-line" d="${line(arc.map(([x, y]) => [x, y]))}"/>`);
    const [spotX, spotY, spotScale] = project(0, 1);
    parts.push(
      `<ellipse class="kp-spot" cx="${f(spotX)}" cy="${f(spotY)}" rx="${f(1.4 * spotScale + 0.6)}" ry="${f(0.5 * spotScale + 0.3)}"/>`
    );
    // Marks on the goal line for the three slots.
    for (const slot of [0, 1, 2] as Slot[]) {
      parts.push(`<path class="kp-slot" d="M${f(50 + slotX(slot) * SLOT_W)} ${f(goalY - 2)} v4"/>`);
    }
    pitch.replaceChildren(...svgShapes(parts.join('')));

    // The goal frame, and the netting either side and over our heads as we look out of it.
    const left = 50 - POST_X * SLOT_W;
    const right = 50 + POST_X * SLOT_W;
    const top = goalY - GOAL_H;
    frame.replaceChildren(
      ...svgShapes(`<rect class="kp-post" x="${f(left - 1.6)}" y="${f(top - 1.6)}" width="3.2" height="${f(GOAL_H + 1.6)}"/>
        <rect class="kp-post" x="${f(right - 1.6)}" y="${f(top - 1.6)}" width="3.2" height="${f(GOAL_H + 1.6)}"/>
        <rect class="kp-post" x="${f(left - 1.6)}" y="${f(top - 1.6)}" width="${f(right - left + 3.2)}" height="3.2"/>`)
    );
    const mesh = `url(#${netId})`;
    nets.replaceChildren(
      ...svgShapes(`<path class="kp-net" fill="${mesh}" d="M${f(left - 1.6)} ${f(top)} L-8 ${f(top - 22)} L-8 ${f(height + 6)} L${f(left - 1.6)} ${f(goalY)} Z"/>
        <path class="kp-net" fill="${mesh}" d="M${f(right + 1.6)} ${f(top)} L108 ${f(top - 22)} L108 ${f(height + 6)} L${f(right + 1.6)} ${f(goalY)} Z"/>
        <path class="kp-net roof" fill="${mesh}" d="M${f(left - 1.6)} ${f(top - 1.6)} H${f(right + 1.6)} L108 ${f(top - 22)} H-8 Z"/>
        <path class="kp-net floor" fill="${mesh}" d="M${f(left)} ${f(goalY)} H${f(right)} L108 ${f(height + 6)} H-8 Z"/>`)
    );
  };

  /** Where the keeper is across the goal, in scene units, and the dive taking them to a new slot. */
  let keeperX = 50;
  let diveFrom = 50;
  let diveAt = -Infinity;

  const placeKeeper = () => {
    const target = 50 + slotX(state.slot) * SLOT_W;
    const k = clamp((performance.now() - diveAt) / DIVE_MS, 0, 1);
    keeperX = diveFrom + (target - diveFrom) * (1 - (1 - k) ** 3);
    keeper.setAttribute('transform', `translate(${f(keeperX)} ${f(layout.goalY + 1)})`);
  };

  /** Starts the keeper across to their new slot from wherever they are now. */
  const startDive = () => {
    diveFrom = keeperX;
    diveAt = performance.now();
  };

  /** Fits the pitch between the score and the bottom of the screen. */
  const fit = () => {
    const box = wrap.getBoundingClientRect();
    const width = Math.max(1, box.width);
    const units = 100 / width;
    pxPerUnit = width / 100;
    const height = Math.max(100, box.height * units);
    const hudBottom = (hud.getBoundingClientRect().bottom - box.top) * units;
    const goalY = height - clamp(height * 0.17, 22, 34);
    const farY = Math.max(hudBottom + 17, goalY - GOAL_H - 50);
    const vanishY = (farY - FAR_SCALE * goalY) / (1 - FAR_SCALE);
    layout = { height, goalY, farY, vanishY };
    scene.setAttribute('viewBox', `0 0 100 ${f(height)}`);
    drawPitch();
    for (const [index, node] of strikers.entries()) {
      const [x, y] = project(STRIKER_X[index], 1);
      node.setAttribute('transform', `translate(${f(x)} ${f(y)})`);
    }
    keeperArt.setAttribute('transform', `scale(${KEEPER_SCALE})`);
    placeKeeper();
  };

  /** A point in the scene's units, in viewport pixels, for the effects layer. */
  const toScreen = (x: number, y: number): [number, number] => {
    const matrix = scene.getScreenCTM();
    if (!matrix) return [0, 0];
    const point = new DOMPoint(x, y).matrixTransform(matrix);
    return [point.x, point.y];
  };

  // ------------------------------------------------------------ balls

  /** A striker steps up: a ball appears at their feet, and they wind up to kick it. */
  const windUp = (shot: KeeperShot, index: number) => {
    const node = svgEl('g', { class: 'kp-ball' });
    const spin = svgEl('g');
    spin.append(...svgShapes(BALL_ART));
    node.append(spin);
    const trail = svgEl('path', { class: 'kp-trail' });
    const shadow = svgEl('ellipse', { class: 'kp-shadow' });
    shadows.append(shadow);
    balls.append(trail, node);
    flights.set(index, {
      shot,
      index,
      node,
      spin,
      shadow,
      trail,
      marker: null,
      kicked: false,
      bent: false,
    });
    const striker = strikers[shot.striker];
    striker.classList.remove('kick');
    replay(striker, 'kick');
  };

  const kick = (flight: Flight) => {
    flight.kicked = true;
    sound.tone(150, 0.1, { type: 'sine', volume: 0.55, slide: 0.55 });
    sound.noiseHit(0.05, { filter: 'lowpass', freq: 2200, volume: 0.35 });
    if (!plan.markers) return;
    const marker = svgEl('ellipse', { class: 'kp-marker' });
    const [x, y] = project(slotX(flight.shot.slot), 0);
    marker.setAttribute('cx', f(x));
    marker.setAttribute('cy', f(y));
    marker.setAttribute('rx', '9');
    marker.setAttribute('ry', '2.6');
    markers.append(marker);
    flight.marker = marker;
  };

  /** A swerving ball whistles as it bends. */
  const bend = (flight: Flight) => {
    flight.bent = true;
    flight.trail.classList.add('bent');
    sound.tone(700, 0.22, { type: 'sine', volume: 0.14, slide: 1.9 });
    sound.noiseHit(0.18, { filter: 'bandpass', freq: 1800, sweep: 4200, volume: 0.12 });
  };

  const drawBall = (flight: Flight, ms: number) => {
    const point = ballAt(flight.shot, ms);
    const [x, y, scale] = project(point.x, point.depth, point.lift);
    const [gx, gy] = project(point.x, point.depth);
    const radius = BALL_R * scale;
    flight.node.setAttribute(
      'transform',
      `translate(${f(x)} ${f(y)}) scale(${(radius / 10).toFixed(3)})`
    );
    flight.spin.setAttribute('transform', `rotate(${point.turn.toFixed(1)})`);
    flight.shadow.setAttribute('cx', f(gx));
    flight.shadow.setAttribute('cy', f(gy));
    flight.shadow.setAttribute('rx', f(radius * 0.95));
    flight.shadow.setAttribute('ry', f(radius * 0.32));
    flight.shadow.style.opacity = (0.55 - Math.min(0.35, point.lift * 0.4)).toFixed(2);
    if (!flight.kicked) {
      flight.trail.removeAttribute('d');
      return;
    }
    // A streak behind the ball, along the way it came, so its line is easy to read.
    const trail = [90, 50, 0].map(back => {
      const past = ballAt(flight.shot, Math.max(flight.shot.kickAt, ms - back));
      const [px, py] = project(past.x, past.depth, past.lift);
      return [px, py] as [number, number];
    });
    flight.trail.setAttribute('d', line(trail));
    flight.trail.style.strokeWidth = `${(radius * 1.4 * pxPerUnit).toFixed(1)}px`;
  };

  const dropFlight = (flight: Flight) => {
    flight.node.remove();
    flight.shadow.remove();
    flight.trail.remove();
    flight.marker?.remove();
    flights.delete(flight.index);
  };

  /** Something flying off from a point in the scene and fading, such as a ball punched away. */
  const fling = (
    x: number,
    y: number,
    scale: number,
    className: string,
    dx: number,
    dy: number
  ) => {
    const at = svgEl('g', { transform: `translate(${f(x)} ${f(y)})` });
    const mover = svgEl('g', { class: className });
    mover.style.setProperty('--dx', `${f(dx)}px`);
    mover.style.setProperty('--dy', `${f(dy)}px`);
    const art = svgEl('g', { transform: `scale(${scale.toFixed(3)})` });
    art.append(...svgShapes(BALL_ART));
    mover.append(art);
    at.append(mover);
    front.append(at);
    later(() => at.remove(), 1100);
    return at;
  };

  // ------------------------------------------------------------ scoring

  const report = () => ctx.report(state.saves, false, state.saves, { goals: state.goals });

  const showScore = () => {
    count.textContent = String(state.saves);
    replay(count, 'bump');
    const passing = state.saves >= ctx.threshold;
    count.classList.toggle('safe', passing);
    need.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const box = need.getBoundingClientRect();
      floatText(box.left + box.width / 2, box.bottom + 40, 'Safe!', 'good');
      sound.chord();
    }
  };

  /** What just happened, in the top corner, clear of the strikers, the balls and the goal. */
  const shout = (text: string, mood: 'good' | 'bad' | 'streak') => {
    call.textContent = text;
    call.className = `kp-call ${mood}`;
    replay(call, 'show');
  };

  const saved = (flight: Flight, run: number) => {
    const { shot } = flight;
    const point = ballAt(shot, shot.arriveAt);
    const [x, y] = project(point.x, 0, point.lift);
    dropFlight(flight);
    // Punched up and away, off towards whichever side is nearer.
    // eslint-disable-next-line sonarjs/pseudo-random -- only which way a punched ball flies
    const either = Math.random() < 0.5 ? -1 : 1;
    const way = shot.slot === 1 ? either : shot.slot - 1;
    fling(x, y, BALL_R / 10, 'kp-punched', way * 34, -60);
    pose(body, 'punch');
    const [sx, sy] = toScreen(x, y);
    shockwave(sx, sy, '#fff8ec', 160);
    burst(sx, sy, { count: 14, colors: ['#2ee6a6', '#ffd23f', '#fff8ec'], spread: 110, size: 9 });
    if (!isSaveStreak(run)) shout(SAVE_WORDS[(run - 1) % SAVE_WORDS.length], 'good');
    sound.thud();
    sound.noiseHit(0.08, { filter: 'lowpass', freq: 2600, volume: 0.5 });
    sound.tone(520 + Math.min(12, run) * 40, 0.12, { type: 'triangle', volume: 0.22 });
    sound.noiseHit(0.7, { filter: 'bandpass', freq: 1300, volume: 0.22, swell: true });
    buzz(30);
    if (isSaveStreak(run)) {
      shout(STREAK_WORDS[(run / 5 - 1) % STREAK_WORDS.length], 'streak');
      sound.cheer();
      sound.streak(Math.min(6, 2 + run / 5));
      burst(sx, sy, { count: 30, spread: 240 });
      buzz([20, 30, 20, 30, 60]);
    }
  };

  const conceded = (flight: Flight) => {
    const { shot } = flight;
    const point = ballAt(shot, shot.arriveAt);
    const [x, y] = project(point.x, 0, point.lift);
    dropFlight(flight);
    // On past the keeper towards us, into the net, which bulges round it.
    const dx = point.x * 9;
    const dy = clamp(layout.height - 14 - y, 6, 30);
    const at = fling(x, y, BALL_R / 10, 'kp-scored', dx, dy);
    const bulge = svgEl('g', { class: 'kp-bulge' });
    bulge.style.setProperty('--dx', `${f(dx)}px`);
    bulge.style.setProperty('--dy', `${f(dy)}px`);
    bulge.append(
      ...svgShapes(
        `<circle r="15" fill="url(#${netId})"/><circle class="kp-bulge-ring" r="15"/><circle class="kp-bulge-ring" r="9"/>`
      )
    );
    at.prepend(bulge);
    pose(body, 'beaten');
    const [sx, sy] = toScreen(x + dx, y + dy);
    shout('GOAL!', 'bad');
    flash('#ff4d5e', 0.35);
    shake('small');
    burst(sx, sy, { count: 10, colors: ['#ff4d5e', '#fff8ec'], spread: 90, size: 8 });
    sound.noiseHit(0.3, { filter: 'bandpass', freq: 2800, sweep: 700, volume: 0.35 });
    sound.tone(240, 0.7, { type: 'sawtooth', volume: 0.12, slide: 0.55, cutoff: 900 });
    sound.noiseHit(0.9, { filter: 'lowpass', freq: 700, volume: 0.3, swell: true });
    sound.bad();
    buzz([80, 40, 80]);
  };

  /** Saves in a row so far, and goals let in, counted as each shot is shown. */
  let run = 0;
  let goals = 0;

  /** Tells the big screen about a shot that just reached the line. */
  const tell = (outcome: ShotOutcome) => {
    if (outcome.saved) {
      run += 1;
      if (isSaveStreak(run)) ctx.event('saves', run);
    } else {
      run = 0;
      goals += 1;
      ctx.event('goal', goals);
    }
  };

  /** Tells the big screen about each shot that just reached the line, and shows it. */
  const settleShots = (outcomes: ShotOutcome[]) => {
    if (outcomes.length === 0) return;
    for (const [index, outcome] of outcomes.entries()) {
      tell(outcome);
      const pip = pips.children[outcome.index];
      pip.className = outcome.saved ? 'save' : 'goal';
      replay(pip, 'pop-in');
      const flight = flights.get(outcome.index);
      if (!flight) continue;
      // After a stall (the phone locked, say) several land at once: only the last couple show.
      if (index < outcomes.length - 2) dropFlight(flight);
      else if (outcome.saved) saved(flight, run);
      else conceded(flight);
    }
    showScore();
    report();
  };

  // ------------------------------------------------------------ diving

  const dive = (way: -1 | 1, moved: boolean) => {
    const zone = way < 0 ? zoneL : zoneR;
    replay(zone, 'hit');
    if (!moved) {
      // Already against the post.
      pose(body, way < 0 ? 'bonk-l' : 'bonk-r');
      sound.tone(200, 0.08, { type: 'square', volume: 0.1 });
      buzz(12);
      return;
    }
    tilt.classList.remove('dive-l', 'dive-r');
    replay(tilt, way < 0 ? 'dive-l' : 'dive-r');
    startDive();
    sound.whiff();
    sound.tone(300, 0.07, { type: 'triangle', volume: 0.14, slide: 1.6 });
    buzz(8);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    if (done || ms < 0 || time >= ctx.endsAt) return;
    const box = wrap.getBoundingClientRect();
    const way = event.clientX - box.left < box.width / 2 ? -1 : 1;
    const result = moveKeeper(plan, state, way, ms);
    state = result.state;
    settleShots(result.outcomes);
    dive(way, result.moved);
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    wrap.classList.add('live');
    sound.go();
    // The referee's whistle.
    sound.tone(2900, 0.12, { type: 'sine', volume: 0.2 });
    sound.tone(2700, 0.3, { type: 'sine', volume: 0.2, at: sound.time + 0.14 });
    buzz(20);
  };

  /** Strikers step up just before each kick, the balls fly, and swerves bend. */
  const flyTick = (ms: number) => {
    while (nextWind < byKick.length && byKick[nextWind].shot.kickAt - WIND_MS <= ms) {
      const { shot, index } = byKick[nextWind];
      if (index >= state.next) windUp(shot, index);
      nextWind += 1;
    }
    for (const flight of flights.values()) {
      if (!flight.kicked && ms >= flight.shot.kickAt) kick(flight);
      if (
        flight.kicked &&
        !flight.bent &&
        flight.shot.bendAt > 0 &&
        headingAt(flight.shot, ms) === flight.shot.slot
      )
        bend(flight);
    }
  };

  const render = (ms: number) => {
    placeKeeper();
    for (const flight of flights.values()) drawBall(flight, ms);
  };

  const finish = () => {
    done = true;
    const result = resolveTo(plan, state, ctx.endsAt - ctx.startsAt);
    state = result.state;
    settleShots(result.outcomes);
    for (const flight of flights.values()) dropFlight(flight);
    ctx.report(state.saves, true, state.saves, { goals: state.goals });
    count.textContent = String(state.saves);
    wrap.classList.remove('live');
    const good = state.saves >= ctx.threshold;
    verdict.textContent = `${formatScore('keeper', state.saves)}${good ? '!' : ': not enough!'}`;
    verdict.className = `kp-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    wrap.classList.add(good ? 'won' : 'lost');
    const [x, y] = toScreen(50 + slotX(state.slot) * SLOT_W, layout.goalY - 20);
    if (good) {
      pose(body, 'cheer');
      sound.good();
      sound.cheer();
      burst(x, y, { count: 30, spread: 220 });
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    if (!started && ms >= 0) begin();
    if (started && !done) {
      flyTick(Math.min(ms, ctx.endsAt - ctx.startsAt));
      const result = resolveTo(plan, state, ms);
      state = result.state;
      settleShots(result.outcomes);
      if (time >= ctx.endsAt) finish();
    }
    render(ms);
  });

  fit();
  // Fonts can land after the first layout and make the score taller.
  later(fit, 400);
  addEventListener('resize', fit);
  wrap.addEventListener('pointerdown', onTap);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      removeEventListener('resize', fit);
      wrap.removeEventListener('pointerdown', onTap);
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
