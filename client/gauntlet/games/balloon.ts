import {
  balloonPlan,
  balloonScore,
  INFLATE_EVERY,
  leakTo,
  press,
  startPumping,
} from '../../../src/game/gauntlet/balloon';
import type { BalloonPlan, PumpSide } from '../../../src/game/gauntlet/balloon';
import { formatScore } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './balloon.css';

/**
 * The balloon, 200 across with its tie at 0,0 and its top at y -212, so it grows up and out from
 * the tie. It has a face for each size: happy, puffed up, straining, then panicking.
 */
const BALLOON = `<path class="bp-skin" d="M0 -4 C-58 -18 -100 -62 -100 -112 C-100 -170 -56 -212 0 -212 C56 -212 100 -170 100 -112 C100 -62 58 -18 0 -4 Z"/>
  <path class="bp-tie" d="M-10 7 L0 -6 L10 7 Q0 11 -10 7 Z"/>
  <path class="bp-marks" d="M-26 -199 Q0 -206 26 -199 M-58 -178 Q-48 -190 -34 -195 M58 -178 Q48 -190 34 -195 M-90 -128 Q-94 -112 -90 -96 M90 -128 Q94 -112 90 -96"/>
  <g class="bp-shine"><ellipse cx="-54" cy="-150" rx="13" ry="30" transform="rotate(32 -54 -150)"/><circle cx="-28" cy="-184" r="7"/></g>
  <g class="bp-patch"><path d="M46 -84 L78 -58 M48 -58 L76 -84"/></g>
  <g class="bp-face bp-f0">
    <ellipse class="bp-cheek" cx="-50" cy="-96" rx="12" ry="7"/><ellipse class="bp-cheek" cx="50" cy="-96" rx="12" ry="7"/>
    <circle class="bp-eye" cx="-28" cy="-120" r="8"/><circle class="bp-eye" cx="28" cy="-120" r="8"/>
    <path class="bp-line" d="M-20 -96 Q0 -80 20 -96"/>
  </g>
  <g class="bp-face bp-f1">
    <ellipse class="bp-cheek" cx="-54" cy="-98" rx="16" ry="10"/><ellipse class="bp-cheek" cx="54" cy="-98" rx="16" ry="10"/>
    <path class="bp-line" d="M-40 -116 Q-28 -132 -16 -116 M16 -116 Q28 -132 40 -116"/>
    <path class="bp-mouth" d="M-26 -100 Q0 -66 26 -100 Z"/>
  </g>
  <g class="bp-face bp-f2">
    <path class="bp-line" d="M-42 -132 L-18 -120 L-42 -108 M42 -132 L18 -120 L42 -108"/>
    <rect class="bp-teeth" x="-28" y="-102" width="56" height="18" rx="5"/>
    <path class="bp-line" d="M-28 -93 H28 M-14 -102 V-84 M0 -102 V-84 M14 -102 V-84"/>
    <path class="bp-sweat" d="M72 -160 Q64 -146 72 -140 Q80 -146 72 -160 Z"/>
  </g>
  <g class="bp-face bp-f3">
    <circle class="bp-white" cx="-30" cy="-124" r="17"/><circle class="bp-white" cx="30" cy="-124" r="17"/>
    <circle class="bp-eye" cx="-28" cy="-121" r="4"/><circle class="bp-eye" cx="28" cy="-121" r="4"/>
    <path class="bp-line" d="M-50 -150 L-18 -146 M50 -150 L18 -146"/>
    <ellipse class="bp-mouth" cx="0" cy="-86" rx="14" ry="18"/>
    <path class="bp-sweat" d="M74 -164 Q66 -150 74 -144 Q82 -150 74 -164 Z M-78 -150 Q-86 -136 -78 -130 Q-70 -136 -78 -150 Z"/>
  </g>`;

/** A cloud about 150 across, centred on 0,0. */
const cloud = (x: number, y: number, scale: number) =>
  `<path class="bp-cloud" transform="translate(${x} ${y}) scale(${scale})" d="M-60 20 Q-82 20 -78 2 Q-76 -14 -56 -12 Q-50 -36 -24 -34 Q-8 -54 18 -40 Q40 -48 50 -26 Q76 -26 74 -2 Q74 20 52 20 Z"/>`;

/** A tower block standing on the ground, with a grid of windows, some of them lit. */
function tower(x: number, width: number, height: number): string {
  const parts = [
    `<rect class="bp-tower" x="${x}" y="${30 - height}" width="${width}" height="${height}"/>`,
  ];
  let index = 0;
  for (let y = 30 - height + 18; y < 0; y += 34) {
    for (let left = x + 12; left < x + width - 18; left += 26) {
      index += 1;
      if (index % 3 !== 0)
        parts.push(`<rect class="bp-win" x="${left}" y="${y}" width="12" height="16"/>`);
    }
  }
  return parts.join('');
}

/**
 * The world around the balloon, with the tie at 0,0 and the ground at y 30. Close up there's a town;
 * as the camera pulls back, tower blocks, clouds, a plane, mountains and the moon come into view.
 */
const WORLD = [
  '<circle class="bp-moon" cx="-1500" cy="-3300" r="260"/>',
  '<circle class="bp-crater" cx="-1580" cy="-3360" r="50"/><circle class="bp-crater" cx="-1420" cy="-3200" r="34"/>',
  cloud(-1100, -1900, 4),
  cloud(1300, -2600, 5),
  '<path class="bp-plane" transform="translate(900 -1500) scale(3)" d="M-40 0 Q-40 -8 -30 -8 H30 Q44 -8 48 0 Q44 6 30 6 H-30 Q-40 6 -40 0 Z M-4 -6 L-18 -30 H-8 L12 -6 Z M-4 4 L-14 24 H-6 L10 4 Z M-38 -6 L-46 -22 H-38 L-28 -6 Z"/>',
  '<path class="bp-mtn" d="M-3600 30 L-2400 -1500 L-1300 30 Z"/>',
  '<path class="bp-snow" d="M-2400 -1500 L-2690 -1130 L-2540 -1180 L-2420 -1080 L-2280 -1190 L-2140 -1140 Z"/>',
  '<path class="bp-mtn" d="M1250 30 L2450 -1900 L3700 30 Z"/>',
  '<path class="bp-snow" d="M2450 -1900 L2140 -1400 L2300 -1470 L2440 -1360 L2590 -1480 L2760 -1400 Z"/>',
  cloud(-560, -640, 1.6),
  cloud(520, -980, 2.2),
  cloud(-250, -420, 0.9),
  tower(-980, 160, 560),
  tower(-760, 150, 420),
  tower(-560, 100, 260),
  tower(380, 110, 240),
  tower(540, 170, 520),
  tower(760, 120, 340),
  tower(-420, 90, 150),
  '<rect class="bp-ground" x="-100000" y="30" width="200000" height="100000"/>',
  '<rect class="bp-wall" x="-300" y="-6" width="56" height="36"/><path class="bp-roof" d="M-306 -4 L-272 -34 L-238 -4 Z"/>',
  '<rect class="bp-wall" x="-210" y="-14" width="70" height="44"/><path class="bp-roof" d="M-218 -12 L-175 -50 L-132 -12 Z"/>',
  '<rect class="bp-door" x="-184" y="8" width="16" height="22"/><rect class="bp-window" x="-204" y="-4" width="14" height="12"/>',
  '<rect class="bp-wall" x="240" y="-10" width="60" height="40"/><path class="bp-roof" d="M234 -8 L270 -42 L306 -8 Z"/>',
  '<rect class="bp-trunk" x="146" y="-4" width="12" height="34"/><circle class="bp-leaves" cx="152" cy="-28" r="28"/>',
  '<path class="bp-post" d="M104 30 V-40 Q104 -52 116 -52"/><circle class="bp-lamp" cx="118" cy="-48" r="6"/>',
  '<circle class="bp-head" cx="-96" cy="-6" r="7"/><path class="bp-limbs" d="M-96 1 V16 M-96 16 L-102 30 M-96 16 L-90 30 M-96 5 L-105 -9 M-96 5 L-87 -9"/>',
  '<path class="bp-tuft" d="M-60 30 L-56 20 L-52 30 M60 30 L64 18 L68 30 M200 30 L204 22 L208 30 M-250 30 L-246 20 L-242 30"/>',
].join('');

/**
 * One plunger pump in its own box: 124 across, its base's bottom middle at 0,0, the handle's top at
 * y -172. The hose leaves from a nub on the side facing the middle.
 */
function pumpArt(side: PumpSide): string {
  const nub = side === 'L' ? 24 : -44;
  return `<ellipse class="bp-pshadow" cx="0" cy="-2" rx="66" ry="8"/>
    <rect class="bp-nub" x="${nub}" y="-50" width="20" height="16" rx="4"/>
    <g class="bp-plunger">
      <rect class="bp-rod" x="-6" y="-152" width="12" height="70"/>
      <rect class="bp-handle" x="-56" y="-172" width="112" height="26" rx="13"/>
      <path class="bp-grip" d="M-40 -165 V-153 M-28 -165 V-153 M28 -165 V-153 M40 -165 V-153"/>
    </g>
    <g class="bp-barrel">
      <rect class="bp-tube" x="-30" y="-112" width="60" height="98" rx="8"/>
      <rect class="bp-band" x="-30" y="-98" width="60" height="9"/>
      <rect class="bp-band" x="-30" y="-36" width="60" height="9"/>
      <text class="bp-letter" x="0" y="-60">${side}</text>
      <rect class="bp-cap" x="-37" y="-119" width="74" height="13" rx="5"/>
    </g>
    <rect class="bp-base" x="-62" y="-16" width="124" height="16" rx="6"/>
    <path class="bp-arrow" d="M-22 -214 H22 L0 -188 Z"/>`;
}

/** The pump's box is this tall, from the base to the top of its arrow. */
const PUMP_TALL = 180;
/** What the camera shows grows quickly at first, then keeps on growing, slower. */
const screenRadius = (air: number) => 40 + 190 * (1 - Math.exp(-air / 35)) + 0.25 * air;
/** How far the camera has pulled back: the world shrinks as the balloon grows. */
const zoomFor = (air: number) => 1 / (1 + air / 15);
/** The air at which the balloon pulls each next face. */
const FACE_AT = [12, 35, 70];
const WORDS = ['BIG!', 'HUGE!', 'MEGA!', 'GIANT!', 'ENORMO!', 'COLOSSAL!', 'TITANIC!', 'COSMIC!'];

const MOTIONS = ['pop-in', 'slam', 'bump', 'jolt', 'bp-drop', 'bp-boing', 'bp-sputter'];

/** Plays one motion class, dropping the others first, since whichever is later in the CSS wins. */
function animate(element: Element, className: string): void {
  element.classList.remove(...MOTIONS);
  replay(element, className);
}

const f = (value: number) => value.toFixed(1);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

interface Layout {
  width: number;
  height: number;
  /** Where the balloon's tie sits on screen. */
  ax: number;
  ay: number;
  /** How much the pumps are scaled up from their 124-wide box. */
  pump: number;
  /** How much the balloon is scaled for this screen, against a 390-wide phone. */
  unit: number;
}

interface Pump {
  /** Sits the pump in its place. Apart from `node`, as a CSS animation there would undo its transform. */
  place: SVGGElement;
  node: SVGGElement;
  plunger: Element;
  barrel: Element;
  hose: SVGPathElement[];
  gulp: SVGPathElement[];
}

function makePump(side: PumpSide): Pump {
  const node = svgEl('g', { class: `bp-pump ${side}` });
  node.append(...svgShapes(pumpArt(side)));
  const place = svgEl('g');
  place.append(node);
  const hose = ['bp-hose-ink', 'bp-hose', 'bp-hose-hi'].map(name => svgEl('path', { class: name }));
  const gulp = ['bp-gulp-ink', 'bp-gulp'].map(name =>
    svgEl('path', { class: `${name} ${side}`, pathLength: 100 })
  );
  return {
    place,
    node,
    plunger: node.querySelector('.bp-plunger')!,
    barrel: node.querySelector('.bp-barrel')!,
    hose,
    gulp,
  };
}

/** A short, scratchy rubber squeak. */
function squeak(pitch: number): void {
  sound.tone(pitch, 0.09, { type: 'square', volume: 0.07, slide: 1.5 });
  sound.tone(pitch * 1.3, 0.08, {
    type: 'square',
    volume: 0.05,
    slide: 0.7,
    at: sound.time + 0.08,
  });
}

/** A stalled pump coughing: a few dry puffs of air and a low splutter. */
function sputter(): void {
  for (let index = 0; index < 4; index += 1) {
    const at = sound.time + index * 0.09;
    sound.noiseHit(0.07, { filter: 'lowpass', freq: 700 - index * 100, volume: 0.4, at });
    sound.tone(95 - index * 8, 0.06, { type: 'sawtooth', volume: 0.18, at });
  }
}

/**
 * Balloon Pump: two plunger pumps feed one balloon. Tap left, right, left, right to blow it up; the
 * same side twice stalls both pumps. The balloon grows past the edges of the screen as the camera
 * pulls back over the town, and it never pops. When hard it leaks, and stalls last longer.
 */
export function runBalloon(
  ctx: GameContext,
  plan: BalloonPlan = balloonPlan(ctx.seed, ctx.level)
): RunningGame {
  const scene = svg('<svg></svg>', 'bp-scene');
  const sky = svgEl('rect', { class: 'bp-sky', x: 0, y: 0 });
  const stars = svgEl('g', { class: 'bp-stars' });
  const world = svgEl('g');
  world.append(...svgShapes(WORLD));
  const peg = svgEl('path', { class: 'bp-peg' });
  const string = svgEl('path', { class: 'bp-string' });
  const pumps: Record<PumpSide, Pump> = { L: makePump('L'), R: makePump('R') };
  const nozzle = svgEl('rect', { class: 'bp-nozzle', width: 24, height: 18, rx: 5 });
  const puffs = svgEl('g');
  const balloon = svgEl('g');
  const body = svgEl('g', { class: 'bp-body' });
  body.append(...svgShapes(BALLOON));
  balloon.append(body);
  scene.append(sky, stars, world, peg, string);
  for (const side of ['L', 'R'] as const) scene.append(...pumps[side].hose, ...pumps[side].gulp);
  scene.append(nozzle, puffs, balloon, pumps.L.place, pumps.R.place);

  const count = el('b', 'bp-count', '0');
  const need = el('span', 'bp-need', `Need ${ctx.threshold}`);
  const leaking = el('span', 'bp-leak', 'Leaking!');
  leaking.hidden = plan.leakPerSecond === 0;
  const hud = el(
    'div',
    'bp-hud',
    count,
    el('div', 'bp-sub', el('span', '', 'pumps'), need, leaking)
  );
  const stallBar = el('div', 'bp-stall', el('b', '', 'STALL!'), el('i'));
  stallBar.hidden = true;
  const ready = el(
    'div',
    'bp-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Left, right, left, right!')
  );
  const verdict = el('div', 'bp-verdict');
  const wrap = el('div', 'bp s0', scene, hud, stallBar, ready, verdict);
  wrap.style.setProperty('--c', plan.color);
  wrap.classList.toggle('leaky', plan.leakPerSecond > 0);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let layout: Layout = { width: 1, height: 1, ax: 0, ay: 0, pump: 1, unit: 1 };
  let state = startPumping();
  let score = 0;
  let started = false;
  let done = false;
  let safe = false;
  /** The air the balloon shows, easing after the real air, and the camera, easing slower still. */
  let shown = 0;
  let camera = 0;
  /** A springy bulge on top of the size: a kick on every pump, so each one overshoots and wobbles. */
  let bulge = 0;
  let bulgeSpeed = 0;
  let face = 0;
  let lastFrame = ctx.now();
  let nextPuffAt = 0;
  let nextHissAt = 0;
  let pose = { angle: 0, sx: 0.4, sy: 0.4 };

  // ------------------------------------------------------------ layout

  const hosePath = (side: PumpSide) => {
    const { width, height, ax, ay, pump } = layout;
    const dir = side === 'L' ? 1 : -1;
    const ox = width * (side === 'L' ? 0.25 : 0.75) + dir * 44 * pump;
    const oy = height - 4 - 42 * pump;
    return `M${f(ox)} ${f(oy)} C${f(ox + dir * 60)} ${f(oy)} ${f(ax - dir * 50)} ${f(ay + 80)} ${f(ax - dir * 5)} ${f(ay + 14)}`;
  };

  const drawStars = () => {
    const shapes: SVGCircleElement[] = [];
    for (let index = 0; index < 26; index += 1) {
      shapes.push(
        svgEl('circle', {
          class: 'bp-star',
          cx: f((((index * 73 + 11) % 100) / 100) * layout.width),
          cy: f((((index * 37 + 5) % 100) / 100) * layout.ay * 0.9),
          r: 1 + (index % 3) * 0.5,
        })
      );
    }
    stars.replaceChildren(...shapes);
  };

  const fit = () => {
    const box = wrap.getBoundingClientRect();
    const width = Math.max(1, box.width);
    const height = Math.max(1, box.height);
    const pump = Math.min((width * 0.38) / 124, (height * 0.34) / PUMP_TALL);
    const ay = height - PUMP_TALL * pump - 16;
    layout = { width, height, ax: width / 2, ay, pump, unit: Math.min(width / 390, ay / 400) };
    scene.setAttribute('viewBox', `0 0 ${f(width)} ${f(height)}`);
    sky.setAttribute('width', f(width));
    sky.setAttribute('height', f(height));
    drawStars();
    for (const side of ['L', 'R'] as const) {
      const x = width * (side === 'L' ? 0.25 : 0.75);
      pumps[side].place.setAttribute(
        'transform',
        `translate(${f(x)} ${f(height - 4)}) scale(${pump.toFixed(3)})`
      );
      const d = hosePath(side);
      for (const path of [...pumps[side].hose, ...pumps[side].gulp]) path.setAttribute('d', d);
    }
    nozzle.setAttribute('x', f(width / 2 - 12));
    nozzle.setAttribute('y', f(ay + 4));
    const pegX = width / 2;
    peg.setAttribute(
      'd',
      `M${f(pegX - 7)} ${f(height - 4)} L${f(pegX)} ${f(height - 22)} L${f(pegX + 7)} ${f(height - 4)} Z`
    );
  };

  // ------------------------------------------------------------ drawing

  /** Where a point on the balloon, in its own 200-wide box, is on the stage. */
  const onBalloon = (x: number, y: number): [number, number] => {
    const turn = (pose.angle * Math.PI) / 180;
    const px = x * pose.sx;
    const py = y * pose.sy;
    return [
      layout.ax + px * Math.cos(turn) - py * Math.sin(turn),
      layout.ay + px * Math.sin(turn) + py * Math.cos(turn),
    ];
  };

  /** The middle of the balloon in viewport pixels, kept on screen so effects there can be seen. */
  const balloonMiddle = (): [number, number] => {
    const box = wrap.getBoundingClientRect();
    const [x, y] = onBalloon(0, -110);
    return [box.left + clamp(x, 40, layout.width - 40), box.top + clamp(y, 90, layout.height)];
  };

  const puff = (x: number, y: number, dx: number, dy: number, radius: number) => {
    const node = svgEl('circle', { class: 'bp-puff', cx: f(x), cy: f(y), r: radius });
    node.style.setProperty('--dx', `${f(dx)}px`);
    node.style.setProperty('--dy', `${f(dy)}px`);
    puffs.append(node);
    later(() => node.remove(), 700);
  };

  /** Pulls a new face, with a squeak, as the balloon passes each size. */
  const setFace = (next: number) => {
    if (next === face) return;
    wrap.classList.remove(`s${face}`);
    wrap.classList.add(`s${next}`);
    if (next > face) {
      animate(body, 'bp-boing');
      squeak(900 + next * 200);
    }
    face = next;
  };

  const drawString = (time: number) => {
    const { ax, ay, height } = layout;
    const sag = Math.max(0, 24 - shown * 0.5);
    let bend = Math.sin(time / 320) * sag;
    if (shown > 35) {
      // A taut string trembles, harder the bigger the balloon gets.
      // eslint-disable-next-line sonarjs/pseudo-random -- only how the string trembles
      bend += (Math.random() - 0.5) * Math.min(5, (shown - 35) / 10);
    }
    const top = ay + 22;
    const bottom = height - 20;
    string.setAttribute(
      'd',
      `M${f(ax)} ${f(top)} Q${f(ax + bend)} ${f((top + bottom) / 2)} ${f(ax)} ${f(bottom)}`
    );
    wrap.classList.toggle('taut', shown > 45);
  };

  /** Moves everything that moves: the balloon swells and sways, and the camera pulls back. */
  const render = (time: number, dt: number) => {
    shown += (state.air - shown) * (1 - Math.exp(-14 * dt));
    camera += (shown - camera) * (1 - Math.exp(-2.5 * dt));
    bulgeSpeed += (-320 * bulge - 10 * bulgeSpeed) * dt;
    bulge = clamp(bulge + bulgeSpeed * dt, -0.3, 0.45);
    const size = (screenRadius(shown) * layout.unit) / 100;
    const stretch = 0.88 + Math.min(0.22, shown / 250);
    const wobble = Math.min(3, shown / 40);
    pose = {
      angle: Math.sin(time / 650) * 3 + Math.sin(time / 170) * wobble,
      sx: size * (1 + bulge * 0.9 + Math.sin(time / 90) * wobble * 0.004),
      sy: size * stretch * (1 + bulge * 0.45),
    };
    const { ax, ay } = layout;
    balloon.setAttribute(
      'transform',
      `translate(${f(ax)} ${f(ay)}) rotate(${pose.angle.toFixed(2)}) scale(${pose.sx.toFixed(4)} ${pose.sy.toFixed(4)})`
    );
    const zoom = zoomFor(camera) * layout.unit;
    world.setAttribute('transform', `translate(${f(ax)} ${f(ay)}) scale(${zoom.toFixed(4)})`);
    drawString(time);
    setFace(FACE_AT.filter(at => shown >= at).length);
  };

  // ------------------------------------------------------------ scoring

  const report = () => ctx.report(score, false, score, { stalls: state.stalls });

  const showScore = (dropped: boolean) => {
    count.textContent = String(score);
    animate(count, dropped ? 'bp-drop' : 'bump');
    const passing = score >= ctx.threshold;
    count.classList.toggle('safe', passing);
    need.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const [x, y] = centerOf(need);
      floatText(x, y + 30, 'Safe!', 'good');
      sound.chord();
    }
  };

  /** Brings the score up to date, after a pump or a leak. */
  const settle = (time: number) => {
    state = leakTo(plan, state, time - ctx.startsAt);
    const next = balloonScore(state);
    if (next === score) return;
    const dropped = next < score;
    score = next;
    showScore(dropped);
    report();
  };

  const setNext = (next: PumpSide | 'any' | null) => {
    wrap.classList.remove('next-L', 'next-R', 'next-any');
    if (next) wrap.classList.add(`next-${next}`);
  };

  // ------------------------------------------------------------ pumping

  const celebrate = (pumped: number) => {
    ctx.event('inflate', pumped);
    const word = WORDS[Math.min(WORDS.length - 1, pumped / INFLATE_EVERY - 1)];
    bigText(word, 'bp-word');
    const [x, y] = balloonMiddle();
    shockwave(x, y, '#fff8ec', 460);
    burst(x, y, { count: 40, spread: 280, size: 14 });
    floatText(x, y + 70, `${pumped} pumps!`, 'good');
    flash(plan.color, 0.4);
    shake('big');
    sound.fanfare();
    buzz([30, 30, 30, 30, 120]);
    bulgeSpeed += 4;
    animate(count, 'slam');
  };

  const pumped = (side: PumpSide) => {
    const pump = pumps[side];
    replay(pump.plunger, 'bp-down');
    replay(pump.barrel, 'bp-squish');
    for (const path of pump.gulp) replay(path, 'bp-go');
    bulgeSpeed = Math.min(6, bulgeSpeed + 2.4);
    const air = Math.min(state.air, 160);
    sound.noiseHit(0.16, {
      filter: 'bandpass',
      freq: 450 + air * 10,
      sweep: 1800 + air * 25,
      volume: 0.32,
    });
    sound.tone(200 + air * 7, 0.13, { type: 'triangle', volume: 0.2, slide: 1.4 });
    sound.tone(120, 0.05, { type: 'sine', volume: 0.3, slide: 0.6 });
    // The rubber squeaks more often the tighter it's stretched.
    if (face > 0 && state.pumps % (4 - face) === 0)
      squeak(1000 + (state.pumps % 5) * 90 + face * 150);
    buzz(12);
    setNext(side === 'L' ? 'R' : 'L');
    if (state.pumps % INFLATE_EVERY === 0) celebrate(state.pumps);
  };

  const stall = (event: PointerEvent, side: PumpSide) => {
    wrap.classList.add('stalled');
    setNext(null);
    stallBar.hidden = false;
    stallBar.style.setProperty('--left', '1');
    animate(stallBar, 'slam');
    replay(pumps[side].node, 'bp-jam');
    animate(body, 'bp-sputter');
    floatText(event.clientX, event.clientY - 40, 'Same side!', 'bad');
    shake('small');
    sound.bad();
    sputter();
    buzz([60, 40, 60]);
    bulgeSpeed -= 3;
    // The nozzle coughs out a few dry puffs.
    for (let index = 0; index < 5; index += 1) {
      puff(layout.ax, layout.ay + 14, (index - 2) * 18, 10 + (index % 2) * 14, 7);
    }
    ctx.event('stall', state.stalls);
    report();
  };

  /** A press while stalled does nothing but clunk. */
  const jammed = () => {
    animate(stallBar, 'jolt');
    sound.tone(130, 0.07, { type: 'square', volume: 0.12 });
    buzz(20);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    if (done || time < ctx.startsAt || time >= ctx.endsAt) return;
    const box = wrap.getBoundingClientRect();
    const side: PumpSide = event.clientX - box.left < box.width / 2 ? 'L' : 'R';
    const result = press(plan, state, side, time - ctx.startsAt);
    state = result.state;
    if (result.outcome === 'stalled') jammed();
    else if (result.outcome === 'stall') stall(event, side);
    else pumped(side);
    settle(time);
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    setNext('any');
    sound.blip(7);
    buzz(10);
  };

  const stallTick = (time: number) => {
    if (!wrap.classList.contains('stalled')) return;
    const left = state.stallUntil - (time - ctx.startsAt);
    if (left > 0) {
      stallBar.style.setProperty('--left', (left / plan.stallMs).toFixed(3));
      return;
    }
    wrap.classList.remove('stalled');
    stallBar.hidden = true;
    setNext('any');
    sound.tone(880, 0.08, { type: 'triangle', volume: 0.18 });
  };

  /** A leaky balloon hisses and puffs air out of its patch. */
  const leakTick = (time: number) => {
    if (plan.leakPerSecond === 0 || state.air <= 0.05) return;
    if (time >= nextPuffAt) {
      nextPuffAt = time + 240;
      const [x, y] = onBalloon(78, -72);
      puff(x, y, 40, -14, 5 + Math.min(10, shown / 12));
    }
    if (time >= nextHissAt) {
      nextHissAt = time + 650;
      sound.noiseHit(0.5, { freq: 5000, volume: 0.06, swell: true });
    }
  };

  const finish = () => {
    done = true;
    state = leakTo(plan, state, ctx.endsAt - ctx.startsAt);
    score = balloonScore(state);
    ctx.report(score, true, score, { stalls: state.stalls });
    count.textContent = String(score);
    setNext(null);
    wrap.classList.remove('stalled');
    stallBar.hidden = true;
    const good = score >= ctx.threshold;
    verdict.textContent = `${formatScore('balloon', score)}${good ? '!' : ': too flat!'}`;
    verdict.className = `bp-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    wrap.classList.add(good ? 'won' : 'lost');
    const [x, y] = balloonMiddle();
    if (good) {
      sound.good();
      sound.streak(5);
      burst(x, y, { count: 34, spread: 240 });
      shockwave(x, y, plan.color, 360);
    } else {
      sound.bad();
      sound.tone(400, 0.6, { type: 'sawtooth', volume: 0.12, slide: 0.4 });
      shake('small');
      buzz(80);
    }
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    const dt = clamp((time - lastFrame) / 1000, 0, 0.05);
    lastFrame = time;
    if (!started && time >= ctx.startsAt) begin();
    if (started && !done) {
      settle(Math.min(time, ctx.endsAt));
      stallTick(time);
      leakTick(time);
      if (time >= ctx.endsAt) finish();
    }
    render(time, dt);
  });

  fit();
  render(ctx.now(), 0);
  addEventListener('resize', fit);
  wrap.addEventListener('pointerdown', onTap);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      removeEventListener('resize', fit);
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
