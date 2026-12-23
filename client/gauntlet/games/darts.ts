import {
  canThrow,
  dartsPlan,
  FLIGHT_MS,
  land,
  rotationAt,
  speedAt,
  startDarts,
  STUN_MS,
} from '../../../src/game/gauntlet/darts';
import type { DartsOutcome, DartsPlan, DartsWheel } from '../../../src/game/gauntlet/darts';
import { formatScore, isHard } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './darts.css';

/** The wheel's radius in its own units. Everything is drawn to this, then scaled to the screen. */
const RADIUS = 34;
/** A dart from its tip to the end of its flights. */
const DART_LONG = 20;
/** How deep a stuck dart's tip sinks into the wheel. */
const EMBED = 3;
/** A new wheel pops in over this long, just before it starts spinning and can be hit. */
const ARRIVE_MS = 260;
const SLICES = 12;
const SHARDS = 6;
/** Each wheel's paint: its two slice colours and its bullseye. */
const LOOKS = [
  ['var(--hot)', 'var(--sun)', 'var(--sky)'],
  ['var(--sky)', 'var(--lilac)', 'var(--hot)'],
  ['var(--mint)', 'var(--sun)', 'var(--hot)'],
  ['var(--lilac)', 'var(--hot)', 'var(--sun)'],
  ['var(--sun)', 'var(--sky)', 'var(--mint)'],
];
const WORDS = ['SMASH!', 'KAPOW!', 'CRACK!', 'BOOM!', 'SPLINTERS!', 'TIMBER!'];

/** A dart with its tip at 0,0 pointing up, and its flights DART_LONG below. */
const DART_ART = `<path class="dw-needle" d="M0 0 L1 5.5 H-1 Z"/>
  <rect class="dw-barrel" x="-1.7" y="5" width="3.4" height="6.5" rx="1.2"/>
  <path class="dw-grip" d="M-1.7 7.2 H1.7 M-1.7 9.2 H1.7"/>
  <rect class="dw-shaft" x="-0.6" y="11.3" width="1.2" height="6"/>
  <path class="dw-flight" d="M0 12.5 L-4.2 18.5 L-3.6 20.5 L0 18.6 L3.6 20.5 L4.2 18.5 Z"/>`;

const f = (value: number) => value.toFixed(2);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const toRad = (degrees: number) => (degrees * Math.PI) / 180;
/** A point at `radius` from the middle, `degrees` clockwise from the top. */
const polar = (radius: number, degrees: number): [number, number] => [
  radius * Math.sin(toRad(degrees)),
  -radius * Math.cos(toRad(degrees)),
];

/** A pie slice from `from` to `to` degrees. */
function slicePath(radius: number, from: number, to: number): string {
  const [x0, y0] = polar(radius, from);
  const [x1, y1] = polar(radius, to);
  return `M0 0 L${f(x0)} ${f(y0)} A${radius} ${radius} 0 0 1 ${f(x1)} ${f(y1)} Z`;
}

/** The wheel: a dark rim with studs, slices in two colours, a pale ring and a bullseye. */
function wheelArt(): string {
  const parts = [
    `<circle class="dw-shadow" cx="1.5" cy="3" r="${RADIUS}"/>`,
    `<circle class="dw-rim" r="${RADIUS}"/>`,
  ];
  for (let index = 0; index < SLICES; index += 1) {
    const from = (index * 360) / SLICES;
    const tone = index % 2 ? 'dw-wb' : 'dw-wa';
    parts.push(`<path class="${tone}" d="${slicePath(RADIUS - 4.5, from, from + 360 / SLICES)}"/>`);
    const [x, y] = polar(RADIUS - 2.2, from + 180 / SLICES);
    parts.push(`<circle class="dw-stud" cx="${f(x)}" cy="${f(y)}" r="0.9"/>`);
  }
  parts.push(
    `<circle class="dw-ring" r="17"/>`,
    `<circle class="dw-bull" r="7.5"/>`,
    `<circle class="dw-eye" r="2.8"/>`,
    `<path class="dw-gleam" d="M-22 -16 A27 27 0 0 1 -8 -26"/>`
  );
  return parts.join('');
}
const WHEEL_ART = wheelArt();

/** A metal pin in the rim, sized so it covers the arc it blocks. */
function pinArt(angle: number, arc: number): string {
  const radius = Math.max(1.8, RADIUS * Math.sin(toRad(arc / 2)) - 0.9);
  return `<g transform="rotate(${angle})">
    <circle class="dw-pin" cy="${-RADIUS}" r="${f(radius)}"/>
    <circle class="dw-pin-hi" cx="${f(-radius * 0.3)}" cy="${f(-RADIUS - radius * 0.3)}" r="${f(radius * 0.32)}"/>
  </g>`;
}

interface Layout {
  /** The scene's size in its own units: 100 across. */
  height: number;
  /** Where the wheel's middle is, and how much it's scaled to fit. */
  cx: number;
  cy: number;
  scale: number;
  /** Where the waiting dart's tip is, and where a thrown one hits the wheel. */
  launchY: number;
  impactY: number;
}

interface ShownWheel {
  index: number;
  wheel: DartsWheel;
  /** When it starts spinning, from the start of the round. */
  atMs: number;
  node: SVGGElement;
  spin: SVGGElement;
  darts: SVGGElement;
  /** Where its darts are stuck, on the wheel. */
  angles: number[];
  look: string[];
  /** Which way it was turning last frame, to hear it turn back. */
  heading: number;
}

interface Flight {
  node: SVGGElement;
  /** When it left the hand and when it lands, on the server's clock. */
  from: number;
  landAt: number;
}

/**
 * Dart Wheel: a wheel spins up top and every tap throws a dart straight up into its bottom. Darts
 * ride round with the wheel. Hit another dart or a pin and it clangs off and stuns you. Fill a
 * wheel and it bursts into splinters, and the next one drops in.
 */
export function runDarts(
  ctx: GameContext,
  plan: DartsPlan = dartsPlan(ctx.seed, ctx.level)
): RunningGame {
  const hard = isHard(ctx.level);

  const scene = svg('<svg viewBox="0 0 100 160"></svg>', 'dw-scene');
  const glow = svgEl('circle', { class: 'dw-glow', r: RADIUS * 1.55 });
  const guide = svgEl('path', { class: 'dw-guide' });
  const wheelPos = svgEl('g');
  const knock = svgEl('g', { class: 'dw-knock' });
  wheelPos.append(knock);
  const hand = svgEl('g');
  const loaded = svgEl('g', { class: 'dw-loaded' });
  loaded.append(...svgShapes(DART_ART));
  hand.append(loaded);
  const flying = svgEl('g');
  const debris = svgEl('g');
  scene.append(glow, guide, wheelPos, hand, flying, debris);

  const count = el('b', 'dw-count', '0');
  const need = el('span', 'dw-need', `Need ${ctx.threshold}`);
  const wild = el('span', 'dw-wild', 'Wild spin!');
  wild.hidden = !hard;
  const hud = el('div', 'dw-hud', count, el('div', 'dw-sub', el('span', '', 'darts'), need, wild));
  const ammo = el('div', 'dw-ammo');
  const stunBar = el('div', 'dw-stun', el('b', '', 'STUNNED!'), el('i'));
  stunBar.hidden = true;
  const ready = el(
    'div',
    'dw-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Tap anywhere to throw!')
  );
  const verdict = el('div', 'dw-verdict');
  const wrap = el('div', 'dw', scene, hud, ammo, stunBar, ready, verdict);
  wrap.classList.toggle('hard', hard);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let layout: Layout = { height: 160, cx: 50, cy: 60, scale: 1, launchY: 130, impactY: 91 };
  let state = startDarts();
  let shown: ShownWheel | null = null;
  let flight: Flight | null = null;
  let started = false;
  let done = false;
  let safe = false;
  let stunned = false;

  // ------------------------------------------------------------ layout

  /** Fits the wheel between the score and the thrower's hand, as big as the screen allows. */
  const fit = () => {
    const box = wrap.getBoundingClientRect();
    const width = Math.max(1, box.width);
    const units = 100 / width;
    const height = Math.max(60, box.height * units);
    const top = (hud.getBoundingClientRect().bottom - box.top) * units + 3;
    const tall = 2 * RADIUS + 2 * DART_LONG;
    const scale = clamp((height - top - 12) / tall, 0.45, 1.15);
    const spare = Math.max(0, height - top - 12 - tall * scale);
    const cy = top + RADIUS * scale + spare * 0.3;
    const launchY = height - 6 - DART_LONG * scale;
    layout = { height, cx: 50, cy, scale, launchY, impactY: cy + (RADIUS - EMBED) * scale };
    scene.setAttribute('viewBox', `0 0 100 ${f(height)}`);
    glow.setAttribute('cx', '50');
    glow.setAttribute('cy', f(cy));
    glow.setAttribute('r', f(RADIUS * 1.55 * scale));
    guide.setAttribute('d', `M50 ${f(launchY - 2)} V${f(cy + (RADIUS + 2) * scale)}`);
    wheelPos.setAttribute('transform', `translate(50 ${f(cy)}) scale(${scale.toFixed(3)})`);
    hand.setAttribute('transform', `translate(50 ${f(launchY)}) scale(${scale.toFixed(3)})`);
  };

  /** A point in the scene's units, in viewport pixels, for the effects layer. */
  const toScreen = (x: number, y: number): [number, number] => {
    const matrix = scene.getScreenCTM();
    if (!matrix) return [0, 0];
    const point = new DOMPoint(x, y).matrixTransform(matrix);
    return [point.x, point.y];
  };

  // ------------------------------------------------------------ wheels

  const fillAmmo = (needed: number) => {
    ammo.replaceChildren(
      ...Array.from({ length: needed }, (_, index) => {
        const icon = svg(`<svg viewBox="-5 -1 10 23">${DART_ART}</svg>`, 'dw-shot');
        icon.style.setProperty('--d', `${index * 40}ms`);
        return icon;
      })
    );
  };

  const spendAmmo = (stuck: number) => {
    const icon = ammo.children[stuck - 1];
    if (icon) replay(icon, 'used');
  };

  const showWheel = (index: number, atMs: number) => {
    const wheel = plan.wheels[index % plan.wheels.length];
    const look = LOOKS[wheel.look % LOOKS.length];
    const node = svgEl('g', { class: 'dw-wheel' });
    node.style.setProperty('--a', look[0]);
    node.style.setProperty('--b', look[1]);
    node.style.setProperty('--c', look[2]);
    const spin = svgEl('g');
    const darts = svgEl('g');
    spin.append(darts, ...svgShapes(WHEEL_ART));
    for (const pin of wheel.pins) spin.append(...svgShapes(pinArt(pin.angle, pin.arc)));
    node.append(spin);
    knock.append(node);
    shown = { index, wheel, atMs, node, spin, darts, angles: [], look, heading: 0 };
    fillAmmo(wheel.needed);
    if (index > 0) {
      replay(node, 'arrive');
      sound.tone(240, 0.2, { type: 'triangle', volume: 0.25, slide: 2.4 });
      later(() => sound.thud(), ARRIVE_MS - 60);
    }
  };

  /** Sticks a dart into the wheel shown, where it landed, with a wobble. */
  const stickDart = (wheel: ShownWheel, angle: number) => {
    const holder = svgEl('g', {
      transform: `rotate(${f(angle)}) translate(0 ${-(RADIUS - EMBED)}) rotate(180)`,
    });
    const dart = svgEl('g', { class: 'dw-dart' });
    dart.append(...svgShapes(DART_ART));
    holder.append(dart);
    wheel.darts.append(holder);
    wheel.angles.push(angle);
    replay(dart, 'thwack');
  };

  /** Something flying off from a point in the scene, spinning, and falling away. */
  const fling = (
    x: number,
    y: number,
    turn: number,
    shapes: Element[],
    dx: number,
    dy: number,
    spin: number,
    className = ''
  ) => {
    const at = svgEl('g', { transform: `translate(${f(x)} ${f(y)})` });
    const mover = svgEl('g', { class: `dw-fling ${className}` });
    mover.style.setProperty('--dx', `${f(dx)}px`);
    mover.style.setProperty('--dy', `${f(dy)}px`);
    mover.style.setProperty('--spin', `${Math.round(spin)}deg`);
    const art = svgEl('g', { transform: `rotate(${f(turn)}) scale(${layout.scale.toFixed(3)})` });
    art.append(...shapes);
    mover.append(art);
    at.append(mover);
    debris.append(at);
    later(() => at.remove(), 1000);
  };

  /** The full wheel bursts: its slices and darts fly apart. */
  const burstWheel = (wheel: ShownWheel, ms: number) => {
    const turn = rotationAt(wheel.wheel, ms - wheel.atMs);
    const { cx, cy, scale } = layout;
    for (let index = 0; index < SHARDS; index += 1) {
      const from = (index * 360) / SHARDS;
      const middle = turn + from + 180 / SHARDS;
      const [dx, dy] = polar(28 + (index % 2) * 10, middle);
      const tone = index % 2 ? 'dw-wb' : 'dw-wa';
      const shard = svgShapes(
        `<path class="${tone}" d="${slicePath(RADIUS, from, from + 360 / SHARDS)}"/>`
      );
      const piece = svgEl('g', { class: 'dw-wheel' });
      piece.style.setProperty('--a', wheel.look[0]);
      piece.style.setProperty('--b', wheel.look[1]);
      piece.append(...shard);
      fling(cx, cy, turn, [piece], dx, dy, (index % 2 ? 1 : -1) * (120 + index * 30), 'shard');
    }
    for (const [index, angle] of wheel.angles.entries()) {
      // Each dart flies straight out the way it was pointing, tumbling as it goes.
      const screen = turn + angle;
      const [x, y] = polar((RADIUS - EMBED + DART_LONG / 2) * scale, screen);
      const [dx, dy] = polar(30, screen);
      const art = svgShapes(`<g transform="translate(0 ${-DART_LONG / 2})">${DART_ART}</g>`);
      fling(cx + x, cy + y, screen + 180, art, dx, dy, (index % 2 ? 1 : -1) * 400, 'dart');
    }
    wheel.node.remove();
    const [sx, sy] = toScreen(cx, cy);
    shockwave(sx, sy, '#fff8ec', 420);
    burst(sx, sy, { count: 36, spread: 260, size: 13 });
    burst(sx, sy, { count: 14, colors: ['#8a4a26', '#c98a4b', '#15122b'], spread: 200, size: 9 });
    flash('#fff8ec', 0.3);
    shake('big');
    sound.crack();
    sound.streak(5);
    buzz([30, 30, 30, 30, 100]);
  };

  // ------------------------------------------------------------ scoring

  const report = () => ctx.report(state.score, false, state.score, { clashes: state.clashes });

  const showScore = () => {
    count.textContent = String(state.score);
    replay(count, 'bump');
    const passing = state.score >= ctx.threshold;
    count.classList.toggle('safe', passing);
    need.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const box = need.getBoundingClientRect();
      floatText(box.left + box.width / 2, box.bottom + 30, 'Safe!', 'good');
      sound.chord();
    }
  };

  // ------------------------------------------------------------ throwing and landing

  const onStuck = (wheel: ShownWheel, angle: number, outcome: DartsOutcome, ms: number) => {
    stickDart(wheel, angle);
    replay(knock, 'hit');
    const [x, y] = toScreen(layout.cx, layout.impactY - 1);
    burst(x, y, { count: 6, colors: ['#c98a4b', '#8a4a26', '#fff8ec'], spread: 50, size: 6 });
    const filledNow = wheel.angles.length;
    sound.tone(150, 0.09, { type: 'triangle', volume: 0.5, slide: 0.5 });
    sound.noiseHit(0.05, { filter: 'lowpass', freq: 1400, volume: 0.35 });
    sound.plink(filledNow * 2);
    buzz(14);
    spendAmmo(filledNow);
    showScore();
    if (outcome !== 'filled') return;
    ctx.event('wheel', state.filled);
    bigText(WORDS[(state.filled - 1) % WORDS.length]);
    floatText(x, y - 60, `Wheel ${state.filled}!`, 'good');
    burstWheel(wheel, ms);
    shown = null;
    ammo.replaceChildren();
  };

  const onClash = (outcome: 'dart' | 'pin') => {
    stunned = true;
    wrap.classList.add('stunned');
    stunBar.hidden = false;
    stunBar.style.setProperty('--left', '1');
    replay(stunBar, 'slam');
    const { cx, impactY } = layout;
    const side = state.clashes % 2 ? 1 : -1;
    fling(cx, impactY, 0, svgShapes(DART_ART), side * 26, 30, side * 520, 'dart');
    replay(knock, 'hit');
    const [x, y] = toScreen(cx, impactY);
    floatText(x, y + 20, outcome === 'pin' ? 'PING!' : 'CLANG!', 'bad');
    burst(x, y, { count: 10, colors: ['#fff8ec', '#ffd23f', '#c9c6e0'], spread: 70, size: 7 });
    flash('#ff4d5e', 0.3);
    shake('small');
    sound.clank();
    sound.tone(outcome === 'pin' ? 2100 : 1500, 0.35, {
      type: 'triangle',
      volume: 0.18,
      slide: 0.98,
    });
    sound.bad();
    buzz([70, 40, 70]);
    ctx.event('clash', state.clashes);
  };

  /** The dart in the air lands: it sticks, fills the wheel, or clangs off. */
  const settle = () => {
    if (!flight) return;
    const ms = flight.landAt - ctx.startsAt;
    flight.node.remove();
    flight = null;
    loaded.classList.remove('gone');
    replay(loaded, 'reload');
    const wheel = shown;
    const result = land(plan, state, ms);
    state = result.state;
    if (wheel && (result.outcome === 'stuck' || result.outcome === 'filled')) {
      onStuck(wheel, result.angle, result.outcome, ms);
    } else if (result.outcome === 'dart' || result.outcome === 'pin') {
      onClash(result.outcome);
    }
    report();
  };

  const throwDart = (time: number) => {
    const node = svgEl('g', { class: 'dw-flying' });
    node.append(...svgShapes(DART_ART));
    flying.append(node);
    flight = { node, from: time, landAt: time + FLIGHT_MS };
    loaded.classList.add('gone');
    sound.whiff();
    sound.tone(500, 0.08, { type: 'triangle', volume: 0.12, slide: 1.8 });
    buzz(6);
  };

  /** A tap while stunned only rattles the hand. */
  const dud = () => {
    replay(stunBar, 'jolt');
    sound.tone(120, 0.07, { type: 'square', volume: 0.12 });
    buzz(20);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    if (done || ms < 0 || time >= ctx.endsAt || flight) return;
    if (stunned) {
      dud();
      return;
    }
    if (!canThrow(state, ms)) return;
    throwDart(time);
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    wrap.classList.add('live');
    sound.go();
    buzz(20);
  };

  const stunTick = (ms: number) => {
    if (!stunned) return;
    const left = state.stunUntil - ms;
    if (left > 0) {
      stunBar.style.setProperty('--left', (left / STUN_MS).toFixed(3));
      return;
    }
    stunned = false;
    wrap.classList.remove('stunned');
    stunBar.hidden = true;
    replay(loaded, 'reload');
    sound.tone(880, 0.08, { type: 'triangle', volume: 0.18 });
  };

  /** Brings on the next wheel just before it starts spinning. */
  const wheelTick = (ms: number) => {
    if (shown || ms < state.wheelAtMs - ARRIVE_MS) return;
    showWheel(state.wheel, state.wheelAtMs);
  };

  /** A hard wheel that turns back creaks, so ears can catch it too. */
  const creak = (wheel: ShownWheel, ms: number) => {
    if (!hard || ms < wheel.atMs) return;
    const heading = Math.sign(speedAt(wheel.wheel, ms - wheel.atMs));
    if (heading !== 0 && wheel.heading !== 0 && heading !== wheel.heading) {
      sound.tone(150, 0.16, { type: 'sawtooth', volume: 0.1, slide: 1.8 });
      replay(wheel.node, 'turn');
    }
    if (heading !== 0) wheel.heading = heading;
  };

  const render = (time: number) => {
    const ms = time - ctx.startsAt;
    if (shown) {
      creak(shown, ms);
      shown.spin.setAttribute(
        'transform',
        `rotate(${f(rotationAt(shown.wheel, ms - shown.atMs))})`
      );
    }
    if (flight) {
      const k = clamp((time - flight.from) / FLIGHT_MS, 0, 1);
      const y = layout.launchY + (layout.impactY - layout.launchY) * k;
      flight.node.setAttribute(
        'transform',
        `translate(50 ${f(y)}) scale(${layout.scale.toFixed(3)}, ${(layout.scale * (1 + 0.25 * (1 - k))).toFixed(3)})`
      );
    }
  };

  const finish = () => {
    done = true;
    if (flight) {
      flight.node.remove();
      flight = null;
    }
    ctx.report(state.score, true, state.score, { clashes: state.clashes });
    count.textContent = String(state.score);
    stunned = false;
    wrap.classList.remove('stunned', 'live');
    stunBar.hidden = true;
    const good = state.score >= ctx.threshold;
    verdict.textContent = `${formatScore('darts', state.score)}${good ? '!' : ': not enough!'}`;
    verdict.className = `dw-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    wrap.classList.add(good ? 'won' : 'lost');
    const [x, y] = toScreen(layout.cx, layout.cy);
    if (good) {
      sound.good();
      sound.streak(5);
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
      if (flight && time >= flight.landAt && flight.landAt <= ctx.endsAt) settle();
      stunTick(ms);
      wheelTick(ms);
      if (time >= ctx.endsAt) finish();
    }
    render(time);
  });

  showWheel(0, 0);
  fit();
  // Fonts can land after the first layout and make the score taller.
  later(fit, 400);
  render(ctx.now());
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
