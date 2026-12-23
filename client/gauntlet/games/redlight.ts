import { durationMs, formatScore } from '../../../src/game/gauntlet/minigames';
import {
  GOAL_M,
  headTurnAt,
  lightAt,
  paceAt,
  redlightPlan,
  redlightScore,
  runOutcome,
} from '../../../src/game/gauntlet/redlight';
import type {
  Hold,
  LightKind,
  RedlightPlan,
  RunOutcome,
} from '../../../src/game/gauntlet/redlight';
import { buzz, confetti, el, ordinal, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './redlight.css';

/**
 * The far view: 100 across and 90 down, the horizon at y 52 with the field's vanishing point in the
 * middle of it. It's cropped from the top on short screens, so the sky gives way first.
 */
const HORIZON = 52;
const FAR_BOTTOM = 90;
/** The close-up view: 100 across and 120 down, the runner's feet near the bottom. */
const NEAR_BOTTOM = 120;
/** How the field's stripes bunch up into the distance, in metres: bigger is flatter. */
const FAR_DEPTH = 10;
const NEAR_DEPTH = 3;
const FAR_BANDS = 13;
const NEAR_BANDS = 15;
const TUFTS = 10;
/** A footstep sounds every this many metres. */
const STRIDE_M = 2.4;
/** Metres worth a cheer on the way. */
const MILESTONES = [25, 50, 75];

const FAR = `<svg viewBox="0 0 100 ${FAR_BOTTOM}" preserveAspectRatio="xMidYMax slice">
  <rect class="rl-sky" x="-60" y="-60" width="220" height="${HORIZON + 60}"/>
  <circle class="rl-sun" cx="78" cy="22" r="9"/>
  <path class="rl-cloud" d="M8 24 Q8 18 14 19 Q16 13 23 15 Q28 12 31 18 Q36 18 35 24 Z"/>
  <path class="rl-cloud" d="M58 10 Q58 6 62 7 Q64 3 69 5 Q73 3 74 8 Q77 8 77 11 Z"/>
  <path class="rl-hill" d="M-60 ${HORIZON} Q-20 34 10 44 Q30 36 52 46 Q76 34 100 42 Q130 36 160 ${HORIZON} Z"/>
  <g class="rl-trees">
    <path d="M4 ${HORIZON} V45 M4 46 L0 ${HORIZON - 2} H8 Z M4 40 L1 47 H7 Z"/>
    <path d="M15 ${HORIZON} V47 M15 47 L11.5 ${HORIZON - 1.5} H18.5 Z M15 42 L12.5 48 H17.5 Z"/>
    <path d="M86 ${HORIZON} V46 M86 46 L82 ${HORIZON - 2} H90 Z M86 40 L83 47 H89 Z"/>
    <path d="M96 ${HORIZON} V47 M96 47 L92.5 ${HORIZON - 1.5} H99.5 Z M96 42 L93.5 48 H98.5 Z"/>
  </g>
  <rect class="rl-grass" x="-60" y="${HORIZON}" width="220" height="60"/>
  <g class="rl-fbands"></g>
  <path class="rl-lane" d="M48.5 ${HORIZON} H51.5 L84 ${FAR_BOTTOM} H16 Z"/>
  <path class="rl-chalk" d="M48.5 ${HORIZON} L16 ${FAR_BOTTOM} M51.5 ${HORIZON} L84 ${FAR_BOTTOM}"/>
  <rect class="rl-tint" x="-60" y="-60" width="220" height="200"/>
  <g class="rl-finish"><path class="rl-tape"/><path class="rl-checks"/></g>
  <g class="rl-watcher"></g>
</svg>`;

/**
 * The watcher, a big round wind-up robot head on a pedestal: its head's middle at 0,0 with a radius
 * of 20, and the pedestal's foot at y 40. Its face and the back of its head sit in their own groups,
 * so they can slide round as it turns.
 */
const WATCHER = `<path class="rl-plinth" d="M-17 40 L-12 24 H12 L17 40 Z"/>
  <path class="rl-plinth-band" d="M-15.2 34 H15.2"/>
  <rect class="rl-neck" x="-6" y="16" width="12" height="9" rx="2"/>
  <path class="rl-aerial" d="M-8 -17 L-12 -28 M8 -17 L12 -28"/>
  <circle class="rl-bulb" cx="-12" cy="-28" r="3.2"/><circle class="rl-bulb" cx="12" cy="-28" r="3.2"/>
  <g class="rl-beams"><path d="M-7 -3 L-46 120 H-8 Z"/><path d="M7 -3 L8 120 H46 Z"/></g>
  <circle class="rl-skull" r="20"/>
  <path class="rl-jaw" d="M-18.4 8 A20 20 0 0 0 18.4 8 Z"/>
  <g class="rl-back">
    <path class="rl-seam" d="M0 -19.6 V19.6"/>
    <circle class="rl-rivet" cx="-10" cy="-11" r="1.4"/><circle class="rl-rivet" cx="10" cy="-11" r="1.4"/>
    <circle class="rl-rivet" cx="-12" cy="5" r="1.4"/><circle class="rl-rivet" cx="12" cy="5" r="1.4"/>
    <path class="rl-vent" d="M-6 11 H6 M-5 14 H5"/>
    <g class="rl-key"><rect class="rl-keyrod" x="-1.6" y="-4" width="3.2" height="8" rx="1"/>
      <path class="rl-keybow" d="M-1.5 -2 Q-12 -10 -12 0 Q-12 10 -1.5 2 Z M1.5 -2 Q12 -10 12 0 Q12 10 1.5 2 Z"/></g>
  </g>
  <g class="rl-front">
    <rect class="rl-visor" x="-16" y="-11" width="32" height="15" rx="7.5"/>
    <circle class="rl-eye" cx="-7.5" cy="-3.5" r="4.6"/><circle class="rl-eye" cx="7.5" cy="-3.5" r="4.6"/>
    <circle class="rl-pupil" cx="-7.5" cy="-3.5" r="1.8"/><circle class="rl-pupil" cx="7.5" cy="-3.5" r="1.8"/>
    <path class="rl-brow" d="M-13 -14 L-3 -11.5 M13 -14 L3 -11.5"/>
    <rect class="rl-grille" x="-8" y="7.5" width="16" height="5.5" rx="2"/>
    <path class="rl-teeth" d="M-4 7.5 V13 M0 7.5 V13 M4 7.5 V13"/>
  </g>
  <path class="rl-shine" d="M-13 -11 Q-9 -16 -3 -17.4"/>`;

const NEAR = `<svg viewBox="0 0 100 ${NEAR_BOTTOM}" preserveAspectRatio="xMidYMax slice">
  <rect class="rl-grass" x="-60" y="-20" width="220" height="${NEAR_BOTTOM + 40}"/>
  <path class="rl-lane" d="M38 -20 H62 L96 ${NEAR_BOTTOM} H4 Z"/>
  <g class="rl-nbands"></g>
  <path class="rl-chalk" d="M38 -20 L4 ${NEAR_BOTTOM} M62 -20 L96 ${NEAR_BOTTOM}"/>
  <g class="rl-tufts"></g>
  <g class="rl-streaks"><path d="M6 30 L2 70"/><path d="M94 40 L98 84"/><path d="M14 10 L10 40"/><path d="M86 6 L90 34"/></g>
  <g class="rl-runner" transform="translate(50 113) scale(0.84)"></g>
</svg>`;

/** The player's runner, seen from behind: feet at 0,0, head up at y -66. */
const RUNNER = `<ellipse class="rl-shadow" cx="0" cy="0" rx="17" ry="4"/>
  <g class="rl-body">
    <g class="rl-leg rl-leg-l"><rect class="rl-pants" x="-10" y="-31" width="8" height="25" rx="3.5"/><ellipse class="rl-shoe" cx="-6" cy="-4" rx="5.4" ry="3.8"/></g>
    <g class="rl-leg rl-leg-r"><rect class="rl-pants" x="2" y="-31" width="8" height="25" rx="3.5"/><ellipse class="rl-shoe" cx="6" cy="-4" rx="5.4" ry="3.8"/></g>
    <g class="rl-arm rl-arm-l"><rect class="rl-sleeve" x="-17" y="-54" width="7" height="21" rx="3.5"/><circle class="rl-hand" cx="-13.5" cy="-32" r="3.6"/></g>
    <g class="rl-arm rl-arm-r"><rect class="rl-sleeve" x="10" y="-54" width="7" height="21" rx="3.5"/><circle class="rl-hand" cx="13.5" cy="-32" r="3.6"/></g>
    <rect class="rl-shirt" x="-12.5" y="-57" width="25" height="30" rx="8"/>
    <rect class="rl-bib" x="-6.5" y="-51" width="13" height="12" rx="2"/>
    <path class="rl-star" d="M0 -49 L1.6 -46.2 L4.6 -45.8 L2.4 -43.6 L3 -40.6 L0 -42 L-3 -40.6 L-2.4 -43.6 L-4.6 -45.8 L-1.6 -46.2 Z"/>
    <circle class="rl-ear" cx="-10.6" cy="-66" r="3"/><circle class="rl-ear" cx="10.6" cy="-66" r="3"/>
    <circle class="rl-hair" cx="0" cy="-67" r="11"/>
    <path class="rl-tuft" d="M-2 -77.5 Q1 -83 5 -80 Q2 -79 1.5 -77"/>
  </g>
  <g class="rl-dizzy" transform="translate(44 -34)"><path d="M-9 -3 l1.2 2.6 2.8 .3 -2.1 1.9 .6 2.8 -2.5 -1.4 -2.5 1.4 .6 -2.8 -2.1 -1.9 2.8 -.3 Z"/><path d="M7 -8 l1.2 2.6 2.8 .3 -2.1 1.9 .6 2.8 -2.5 -1.4 -2.5 1.4 .6 -2.8 -2.1 -1.9 2.8 -.3 Z"/></g>`;

const TUFT = '<path class="rl-tuftg" d="M-3 0 L-4 -6 L-1 -1 L0 -8 L1 -1 L4 -6 L3 0 Z"/>';

const f = (value: number) => value.toFixed(2);

const POSES = ['rl-launch', 'rl-teeter'];

/** Plays one of the runner's moves, dropping the other first, since whichever is later in the CSS wins. */
function pose(element: Element, className: string): void {
  element.classList.remove(...POSES);
  replay(element, className);
}

/** Where something `z` metres ahead sits down the far view, between the horizon and the bottom. */
const farY = (z: number) =>
  HORIZON + ((FAR_BOTTOM - HORIZON) * FAR_DEPTH) / (Math.max(0, z) + FAR_DEPTH);
/** The same for the close-up, which looks down at the ground right in front of the runner. */
const nearY = (z: number) => (NEAR_BOTTOM * NEAR_DEPTH) / (Math.max(0, z) + NEAR_DEPTH);
/** Half the lane's width at a height in each view. */
const farLane = (y: number) => 1.5 + (32.5 * (y - HORIZON)) / (FAR_BOTTOM - HORIZON);
const nearLane = (y: number) => 12 + (34 * (y + 20)) / (NEAR_BOTTOM + 20);

const PROMPTS: Record<LightKind, [string, string]> = {
  green: ['RUN!', 'go'],
  warn: ['RUN!', 'go'],
  fake: ['RUN!', 'go'],
  red: ['FREEZE!', 'stop'],
};

/**
 * Red Light: red light, green light. The top of the screen is the far end of the field, where a
 * giant wind-up watcher stands with its back turned. Hold anywhere to run while the light is green.
 * It turns round for red, and anyone still running a moment later is caught. Every metre counts,
 * and the finish line ends the round early.
 */
export function runRedlight(
  ctx: GameContext,
  plan: RedlightPlan = redlightPlan(ctx.seed, ctx.level)
): RunningGame {
  const total = durationMs('redlight', ctx.level, ctx.seed);

  const far = svg(FAR, 'rl-far');
  const watcher = far.querySelector<SVGGElement>('.rl-watcher')!;
  watcher.append(...svgShapes(WATCHER));
  const front = watcher.querySelector<SVGGElement>('.rl-front')!;
  const back = watcher.querySelector<SVGGElement>('.rl-back')!;
  const finishLine = far.querySelector<SVGGElement>('.rl-finish')!;
  const tape = finishLine.querySelector<SVGPathElement>('.rl-tape')!;
  const checks = finishLine.querySelector<SVGPathElement>('.rl-checks')!;
  const farBands = Array.from({ length: FAR_BANDS }, () =>
    svgEl('rect', { class: 'rl-band', x: -60, width: 220 })
  );
  far.querySelector('.rl-fbands')!.append(...farBands);

  const near = svg(NEAR, 'rl-near');
  const nearBands = Array.from({ length: NEAR_BANDS }, () =>
    svgEl('rect', { class: 'rl-band', x: -60, width: 220 })
  );
  near.querySelector('.rl-nbands')!.append(...nearBands);
  const tufts = Array.from({ length: TUFTS }, () => {
    const tuft = svgEl('g');
    tuft.append(...svgShapes(TUFT));
    return tuft;
  });
  near.querySelector('.rl-tufts')!.append(...tufts);
  const runner = near.querySelector<SVGGElement>('.rl-runner')!;
  const body = svgEl('g', { class: 'rl-pose' });
  body.append(...svgShapes(RUNNER));
  // The shadow and the dizzy stars stay put when the runner topples over.
  runner.append(body.querySelector('.rl-shadow')!, body, body.querySelector('.rl-dizzy')!);

  const lamps = (['red', 'amber', 'green'] as const).map(name => el('i', `rl-lamp ${name}`));
  const light = el('div', 'rl-light', ...lamps);
  const split = el('div', 'rl-split', light);

  const metres = el('b', 'rl-metres', '0');
  const need = el('span', 'rl-need', `Need ${ctx.threshold}m`);
  const hud = el('div', 'rl-hud', el('div', 'rl-count', metres, el('small', '', 'm')), need);
  const prompt = el('div', 'rl-prompt go', 'RUN!');
  const dot = el('i', 'rl-dot');
  const flag = el('i', 'rl-flag');
  flag.style.left = `${Math.min(100, ctx.threshold)}%`;
  const fill = el('i', 'rl-fill');
  const meter = el('div', 'rl-meter', fill, flag, dot, el('i', 'rl-goal'));
  const placeText = el('b', '', '');
  const ofText = el('small', '', '');
  const badge = el('div', 'rl-rank', placeText, ofText);
  badge.hidden = true;
  const ready = el(
    'div',
    'rl-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Hold anywhere to run. Let go on red!')
  );
  const verdict = el('div', 'rl-verdict');
  const wrap = el(
    'div',
    'rl green waiting',
    far,
    near,
    split,
    hud,
    prompt,
    meter,
    badge,
    ready,
    verdict
  );
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  const pointers = new Set<number>();
  const holds: Hold[] = [];
  /** When the fingers went down, from the start of the round, while any is down. */
  let holdFrom: number | null = null;
  let started = false;
  let done = false;
  let caught = false;
  let distance = 0;
  let shownMetres = 0;
  let phaseIndex = -1;
  let lastKind: LightKind = 'green';
  let stride = 0;
  let milestone = 0;
  let safe = false;
  /** Holding when the light went red: letting go in the grace is a close shave worth a cheer. */
  let heldIntoRed = false;
  let place = 0;

  const elapsed = () => ctx.now() - ctx.startsAt;
  const holding = () => holdFrom !== null;
  const allHolds = (): Hold[] =>
    holdFrom === null ? holds : [...holds, { from: holdFrom, to: Infinity }];

  // ------------------------------------------------------------ drawing

  const say = (text: string, tone: string) => {
    prompt.textContent = text;
    prompt.className = `rl-prompt ${tone}`;
    replay(prompt, 'slam');
  };

  /** Turns the watcher: its back slides off one side as its face comes round from the other. */
  const turnHead = (turn: number) => {
    const angle = turn * Math.PI;
    const showFront = turn > 0.5;
    const side = showFront ? Math.PI - angle : angle;
    const squash = Math.max(0.02, Math.cos(side));
    const slide = 19 * Math.sin(side) * (showFront ? 1 : -1);
    const group = showFront ? front : back;
    group.setAttribute('transform', `translate(${f(slide)} 0) scale(${f(squash)} 1)`);
    front.style.display = showFront ? '' : 'none';
    back.style.display = showFront ? 'none' : '';
    wrap.classList.toggle('facing', turn > 0.5);
  };

  /** The far end comes closer as the runner gets there: the watcher looms and the line slides down. */
  const drawFar = (run: number) => {
    const near01 = Math.min(1, run / GOAL_M);
    const scale = 0.5 / (1 - 0.5 * near01);
    // The watcher stands a little past the line, and never comes so close that the light hides it.
    const foot = farY(GOAL_M + 4 - run * 0.87);
    watcher.setAttribute('transform', `translate(50 ${f(foot)}) scale(${f(scale)})`);
    const lineY = farY(GOAL_M - run);
    const half = farLane(lineY);
    const thick = Math.max(0.6, (lineY - HORIZON) * 0.08);
    tape.setAttribute('d', `M${f(50 - half)} ${f(lineY)} H${f(50 + half)}`);
    checks.setAttribute('d', `M${f(50 - half)} ${f(lineY)} H${f(50 + half)}`);
    tape.style.strokeWidth = String(thick * 1.6);
    checks.style.strokeWidth = String(thick * 1.6);
    checks.style.strokeDasharray = `${f(thick)} ${f(thick)}`;
    const shift = run % 12;
    for (const [index, band] of farBands.entries()) {
      const z = index * 12 - shift;
      const top = farY(z + 6);
      band.setAttribute('y', f(top));
      band.setAttribute('height', f(Math.max(0, farY(z) - top)));
    }
  };

  /** The ground rushes past under the runner: stripes and tufts slide down and grow. */
  const drawNear = (run: number) => {
    const shift = run % 3;
    for (const [index, band] of nearBands.entries()) {
      const z = index * 3 - shift;
      const top = nearY(z + 1.5);
      band.setAttribute('y', f(top));
      band.setAttribute('height', f(Math.max(0, nearY(z) - top)));
    }
    const gap = 2.2;
    const tuftShift = run % (gap * 2);
    for (const [index, tuft] of tufts.entries()) {
      const z = Math.floor(index / 2) * gap * 2 + (index % 2) * gap - tuftShift + 0.4;
      const y = nearY(z);
      const size = (y / NEAR_BOTTOM) * 1.8 + 0.3;
      const x = 50 + (index % 2 === 0 ? -1 : 1) * (nearLane(y) + 4 + size * 3 + ((index * 7) % 5));
      tuft.setAttribute('transform', `translate(${f(x)} ${f(y)}) scale(${f(size)})`);
    }
  };

  const drawMeter = (run: number) => {
    const share = `${f(Math.min(100, (run / GOAL_M) * 100))}%`;
    dot.style.left = share;
    fill.style.width = share;
  };

  // ------------------------------------------------------------ the light

  const setLight = (kind: LightKind) => {
    wrap.classList.remove('green', 'warn', 'red', 'fake');
    wrap.classList.add(kind);
  };

  /** A servo whine as the head starts to turn, real or fake: it sounds the same either way. */
  const whirr = (ms: number) => {
    const seconds = Math.max(0.15, Math.min(0.9, ms / 1000));
    sound.tone(220, seconds, { type: 'sawtooth', volume: 0.09, slide: 2.4, cutoff: 1400 });
    sound.noiseHit(seconds, {
      filter: 'bandpass',
      freq: 600,
      sweep: 2400,
      volume: 0.12,
      swell: true,
    });
  };

  const onPhase = (index: number) => {
    const phase = plan.phases[index];
    const was = lastKind;
    lastKind = phase.kind;
    // Once caught, the light stays red and the watcher keeps staring.
    if (caught) return;
    setLight(phase.kind);
    if (done) return;
    switch (phase.kind) {
      case 'green': {
        if (index === 0) break;
        say(...PROMPTS.green);
        sound.go();
        buzz(25);
        if (was === 'red') sound.whoosh();
        if (was === 'fake') {
          const [x, y] = centerOf(light);
          floatText(x, y + 50, 'Psych!', 'good');
          sound.tone(660, 0.12, { type: 'triangle', volume: 0.18, slide: 1.5 });
        }
        replay(light, 'bump');
        break;
      }
      case 'warn':
      case 'fake': {
        whirr(phase.kind === 'fake' ? phase.ms / 2 : phase.ms);
        replay(light, 'jolt');
        buzz(10);
        break;
      }
      case 'red': {
        heldIntoRed = holding();
        say(...PROMPTS.red);
        sound.slam();
        sound.tone(110, 0.4, { type: 'square', volume: 0.16, slide: 0.7 });
        flash('#ff4d5e', 0.2);
        replay(light, 'slam');
        replay(far, 'rl-glare');
        buzz(60);
        break;
      }
    }
  };

  // ------------------------------------------------------------ running

  const report = () => ctx.report(shownMetres, false, shownMetres);

  const showMetres = (value: number) => {
    if (value === shownMetres) return;
    shownMetres = value;
    metres.textContent = String(value);
    report();
    const passing = value >= ctx.threshold;
    if (passing && !safe) {
      safe = true;
      wrap.classList.add('safe');
      const [x, y] = centerOf(need);
      floatText(x, y + 30, 'Safe!', 'good');
      sound.chord();
      replay(need, 'bump');
    }
    const next = MILESTONES.filter(mark => value >= mark).length;
    if (next > milestone) {
      milestone = next;
      const [x, y] = centerOf(metres);
      floatText(x + 40, y, `${MILESTONES[next - 1]}m!`, 'good');
      replay(metres, 'bump');
      sound.streak(3);
    }
  };

  /** A footstep every stride, left then right, and dust kicked up at the heels. */
  const footsteps = () => {
    const step = Math.floor(distance / STRIDE_M);
    if (step === stride) return;
    stride = step;
    sound.noiseHit(0.05, { filter: 'lowpass', freq: step % 2 ? 900 : 700, volume: 0.16 });
    sound.tone(step % 2 ? 95 : 80, 0.05, { type: 'sine', volume: 0.22, slide: 0.6 });
  };

  const press = (event: PointerEvent) => {
    event.preventDefault();
    if (done) return;
    pointers.add(event.pointerId);
    if (holdFrom !== null) return;
    holdFrom = elapsed();
    wrap.classList.add('held');
    if (started) {
      pose(body, 'rl-launch');
      sound.tone(300, 0.08, { type: 'triangle', volume: 0.12, slide: 1.6 });
      buzz(8);
    }
  };

  const letGo = (time: number) => {
    if (holdFrom === null) return;
    holds.push({ from: holdFrom, to: time });
    holdFrom = null;
    wrap.classList.remove('held');
    if (done || !started) return;
    // Skidding to a stop: the faster they were going, the bigger the skid.
    pose(body, 'rl-teeter');
    sound.noiseHit(0.18, { filter: 'bandpass', freq: 1800, sweep: 600, volume: 0.14 });
    const { phase } = lightAt(plan, time);
    if (phase.kind === 'red' && heldIntoRed && time < phase.atMs + plan.graceMs) {
      heldIntoRed = false;
      const [x, y] = centerOf(runner);
      floatText(x + 90, y - 70, 'Phew!', 'good');
      sound.tone(990, 0.1, { type: 'triangle', volume: 0.2 });
      buzz(15);
    }
  };

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size === 0) letGo(elapsed());
  };

  /** Every finger counts as lifted when the page loses focus, since their ups won't arrive. */
  const releaseAll = () => {
    pointers.clear();
    letGo(elapsed());
  };

  // ------------------------------------------------------------ the end

  const finishVerdict = (text: string, tone: string) => {
    verdict.textContent = text;
    verdict.className = `rl-verdict ${tone}`;
    replay(verdict, 'slam');
  };

  /** Two red beams from the watcher's eyes onto the runner, drawn over everything. */
  const zap = () => {
    const box = wrap.getBoundingClientRect();
    const [ex, ey] = centerOf(front);
    const [rx, ry] = centerOf(runner);
    for (const side of [-1, 1]) {
      const fromX = ex + side * 10 - box.left;
      const fromY = ey - box.top;
      const toX = rx - box.left;
      const toY = ry - 20 - box.top;
      const beam = el('i', 'rl-zap');
      beam.style.left = `${f(fromX)}px`;
      beam.style.top = `${f(fromY)}px`;
      beam.style.width = `${f(Math.hypot(toX - fromX, toY - fromY))}px`;
      beam.style.setProperty('--a', `${f(Math.atan2(toY - fromY, toX - fromX))}rad`);
      wrap.append(beam);
    }
  };

  const onCaught = (outcome: RunOutcome) => {
    done = true;
    caught = true;
    distance = outcome.metres;
    ctx.report(0, true, 0, { caught: 1 });
    ctx.event('caught');
    wrap.classList.add('caught', 'over');
    wrap.classList.remove('held');
    turnHead(1);
    say('CAUGHT!', 'stop');
    zap();
    sound.boom();
    sound.bad();
    flash('#ff4d5e', 0.6);
    shake('big');
    buzz([120, 60, 240]);
    later(() => {
      const [x, y] = centerOf(runner);
      shockwave(x, y, '#ff4d5e', 300);
      burst(x, y, { count: 26, colors: ['#ff4d5e', '#fff8ec', '#ffd23f'], spread: 200, size: 11 });
      bigText('CAUGHT!', 'bad');
      sound.heartbreak();
    }, 260);
    later(() => finishVerdict(`Moved on red at ${Math.floor(outcome.metres)}m`, 'bad'), 700);
  };

  const onFinish = () => {
    done = true;
    distance = GOAL_M;
    showMetres(GOAL_M);
    ctx.report(GOAL_M, true, GOAL_M, { caught: 0 });
    wrap.classList.add('won', 'over');
    wrap.classList.remove('held');
    say('FINISH!', 'go');
    const [x, y] = centerOf(runner);
    shockwave(x, y, '#ffd23f', 420);
    burst(x, y, { count: 44, spread: 280, size: 14 });
    bigText('FINISH!', 'good');
    flash('#2ee6a6', 0.4);
    confetti(80);
    sound.fanfare();
    sound.cheer();
    buzz([30, 40, 30, 40, 120]);
    later(() => finishVerdict(`${GOAL_M}m! Made it!`, 'good'), 600);
  };

  const onTimeUp = () => {
    done = true;
    const outcome = runOutcome(plan, allHolds(), total);
    distance = outcome.metres;
    const score = redlightScore(outcome);
    showMetres(score);
    ctx.report(score, true, score, { caught: 0 });
    wrap.classList.add('over');
    wrap.classList.remove('held');
    const good = score >= ctx.threshold;
    say('TIME!', good ? 'go' : 'stop');
    finishVerdict(
      good
        ? `Safe at ${formatScore('redlight', score)}!`
        : `Only ${formatScore('redlight', score)}: too slow!`,
      good ? 'good' : 'bad'
    );
    if (good) {
      sound.good();
      sound.streak(5);
      const [x, y] = centerOf(metres);
      burst(x, y, { count: 30, spread: 220 });
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  // ------------------------------------------------------------ every frame

  const begin = () => {
    started = true;
    ready.hidden = true;
    wrap.classList.remove('waiting');
    say('RUN!', 'go');
    sound.go();
    buzz(20);
    if (holding()) pose(body, 'rl-launch');
  };

  /** Moves the runner on to `at`, and ends the round if they're caught, home or out of time. */
  const run = (ms: number, at: number) => {
    const outcome = runOutcome(plan, allHolds(), at);
    if (outcome.caughtMs !== null) {
      onCaught(outcome);
      return;
    }
    if (outcome.finishMs !== null) {
      onFinish();
      return;
    }
    distance = outcome.metres;
    showMetres(redlightScore(outcome));
    if (ms >= total) {
      onTimeUp();
      return;
    }
    if (holdFrom === null) return;
    footsteps();
    // Faster strides as the runner gets up to speed.
    const pace = paceAt(plan, at - Math.max(0, holdFrom));
    wrap.style.setProperty('--stride', `${Math.round(520 - pace * 13)}ms`);
  };

  const tick = () => {
    const ms = elapsed();
    if (!started && ms >= 0) begin();
    const at = Math.max(0, Math.min(ms, total));
    const { index } = lightAt(plan, at);
    if (index !== phaseIndex) {
      phaseIndex = index;
      onPhase(index);
    }
    if (started && !done) run(ms, at);
    // Past the end the watcher still finishes turning its back, rather than freezing mid-turn.
    if (!caught) turnHead(headTurnAt(plan, Math.max(0, ms)));
    drawFar(distance);
    drawNear(distance);
    drawMeter(distance);
  };

  const stop = everyFrame(tick);
  const onBlur = () => releaseAll();
  const onVisibility = () => {
    if (document.hidden) releaseAll();
  };
  wrap.addEventListener('pointerdown', press);
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  // A long press on a phone would otherwise open a menu or start selecting.
  const noMenu = (event: Event) => event.preventDefault();
  wrap.addEventListener('contextmenu', noMenu);
  tick();
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', release);
      removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const timer of timers) clearTimeout(timer);
    },
    rank(next, of) {
      badge.hidden = false;
      placeText.textContent = ordinal(next);
      ofText.textContent = ` / ${of}`;
      badge.classList.toggle('first', next === 1);
      if (next !== place) replay(badge, place === 0 ? 'pop-in' : 'bump');
      place = next;
    },
  };
}
