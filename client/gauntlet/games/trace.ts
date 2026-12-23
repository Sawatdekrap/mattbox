import { formatThreshold, MINIGAMES, PATH_POINTS } from '../../../src/game/gauntlet/minigames';
import type { Point } from '../../../src/game/gauntlet/minigames';
import {
  nearestOn,
  resample,
  thinPath,
  tracePlan,
  traceScore,
} from '../../../src/game/gauntlet/trace';
import type { TraceKind, TracePlan } from '../../../src/game/gauntlet/trace';
import { buzz, el, replay, sound, svg, svgEl } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { capture, everyFrame, svgPoint } from './context';
import type { GameContext, RunningGame } from './context';
import './trace.css';

/** Under this many percent off, a drawing is a perfect trace. */
const PERFECT = 3;
/** A new point only counts once the finger has moved this far, in box units, so slow strokes stay light. */
const MIN_STEP = 0.6;
/** Points can land a little past the box, but no further: the results clamp them there anyway. */
const REACH = 10;
/** How often the marker fizzes while it moves. */
const FIZZ_MS = 55;
/** A spark flies off the marker every this many box units it travels. */
const SPARK_EVERY = 3.5;
/** How long the score takes to count up on the reveal. */
const COUNT_MS = 700;
/** How many "this far off" whiskers the reveal draws from the shape to the drawing. */
const WHISKERS = 30;

const KIND_NAMES: Record<TraceKind, string> = {
  circle: 'a circle',
  square: 'a square',
  triangle: 'a triangle',
  heart: 'a heart',
  zigzag: 'a zigzag',
  star: 'a star',
  spiral: 'a spiral',
  wave: 'an S-curve',
  bolt: 'a lightning bolt',
  house: 'a house',
  blob: 'a blob',
};

/** The board: a dotted square, a little bigger than the shape's 100 × 100 box. */
const BOARD = `<svg viewBox="-4 -4 108 108">
  <defs>
    <pattern id="tr-dots" width="10" height="10" patternUnits="userSpaceOnUse">
      <circle class="tr-dot" cx="5" cy="5" r="0.7"/>
    </pattern>
  </defs>
  <rect class="tr-bg" x="-2" y="-2" width="104" height="104" rx="5"/>
  <rect class="tr-grid" x="-2" y="-2" width="104" height="104" rx="5" fill="url(#tr-dots)"/>
</svg>`;

const round1 = (value: number) => Math.round(value * 10) / 10;
const clampReach = (value: number) => Math.min(100 + REACH, Math.max(-REACH, value));

/** A polyline as an SVG path. A single point becomes a dot, thanks to the round caps. */
function pathOf(points: readonly Point[], closed = false): string {
  if (points.length === 0) return '';
  const list = points.length === 1 ? [points[0], points[0]] : points;
  const corners = list.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`);
  return `M${corners.join(' L')}${closed ? ' Z' : ''}`;
}

/** A path that dashes can be measured along: pathLength 100 makes dashes a share of its length. */
const strokePath = (className: string) => svgEl('path', { class: className, pathLength: 100 });

/**
 * Trace It: a shape's outline shows in a square. The moment a finger touches down it vanishes,
 * and the player draws it from memory in one stroke, at the same place and size. Lifting the
 * finger, or time running out, ends the drawing. Then the shape comes back over it, with whiskers
 * showing how far off each part was, and the score counts up.
 */
export function runTrace(
  ctx: GameContext,
  plan: TracePlan = tracePlan(ctx.seed, ctx.level)
): RunningGame {
  const board = svg(BOARD, 'tr-board');

  // The drawing goes under the shape, so the shape comes back over it on the reveal.
  const ink = svgEl('g', { class: 'tr-ink' });
  const inkLayers = ['tr-glow', 'tr-edge', 'tr-core', 'tr-shine'].map(name =>
    svgEl('path', { class: name })
  );
  ink.append(...inkLayers);
  const whiskers = svgEl('g', { class: 'tr-whiskers' });
  const shapeGroup = svgEl('g', { class: 'tr-shape-g' });
  const shapeLayers = ['tr-shape-glow', 'tr-shape-under', 'tr-shape', 'tr-ants'].map(strokePath);
  for (const layer of shapeLayers) layer.setAttribute('d', pathOf(plan.shape, plan.closed));
  shapeGroup.append(...shapeLayers);
  const sparks = svgEl('g');
  const tip = svgEl('g', { class: 'tr-tip' });
  tip.append(
    svgEl('circle', { class: 'tr-tip-ring', r: 4 }),
    svgEl('circle', { class: 'tr-tip-dot', r: 2.2 })
  );
  board.append(ink, whiskers, shapeGroup, sparks, tip);

  const cue = el('div', 'tr-cue', 'Get ready…');
  const sub = el('div', 'tr-sub', 'Remember the shape!');
  const scoreNumber = el('b');
  const scoreText = el('div', 'tr-score', scoreNumber, el('span', '', ' off'));
  scoreText.hidden = true;
  const verdict = el('div', 'tr-verdict');
  const top = el('div', 'tr-top', cue, scoreText, sub, verdict);
  const boardWrap = el('div', 'tr-boardwrap', board);
  const wrap = el('div', 'tr wait', top, boardWrap);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  const drawing: Point[] = [];
  let phase: 'wait' | 'show' | 'draw' | 'count' | 'done' = 'wait';
  let strokeId: number | null = null;
  let score = MINIGAMES.trace.worst;
  let countFrom = 0;
  let countStep = 0;
  let lastFizzAt = 0;
  let fizzes = 0;
  let sinceFizz = 0;
  let sinceSpark = 0;

  const setCue = (text: string, hint: string, motion = 'slam') => {
    cue.textContent = text;
    sub.textContent = hint;
    replay(cue, motion);
  };

  // ------------------------------------------------------------ remember it

  const showShape = () => {
    phase = 'show';
    wrap.classList.replace('wait', 'show');
    setCue('Remember it!', 'Then draw it in one go');
    flash('#fff8ec', 0.25);
    sound.whoosh();
    sound.tone(520, 0.3, { type: 'triangle', volume: 0.22, slide: 2 });
    buzz(15);
  };

  // ------------------------------------------------------------ drawing

  const redraw = () => {
    const d = pathOf(drawing);
    for (const layer of inkLayers) layer.setAttribute('d', d);
    const [x, y] = drawing.at(-1)!;
    tip.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  };

  /** A spark that flies off the marker's tip and fades. */
  const spark = ([x, y]: Point) => {
    // eslint-disable-next-line sonarjs/pseudo-random -- only which way a spark flies
    const angle = Math.random() * Math.PI * 2;
    // eslint-disable-next-line sonarjs/pseudo-random -- only how far a spark flies
    const reach = 4 + Math.random() * 6;
    const holder = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    const bit = svgEl('circle', { class: fizzes % 2 ? 'tr-spark alt' : 'tr-spark', r: 1 });
    bit.style.setProperty('--dx', `${(Math.cos(angle) * reach).toFixed(1)}px`);
    bit.style.setProperty('--dy', `${(Math.sin(angle) * reach).toFixed(1)}px`);
    holder.append(bit);
    sparks.append(holder);
    later(() => holder.remove(), 450);
  };

  /** The marker fizzes as it goes, brighter and higher the faster it moves. */
  const fizz = (at: number) => {
    if (at - lastFizzAt < FIZZ_MS) return;
    const speed = Math.min(1, sinceFizz / Math.max(1, at - lastFizzAt) / 0.25);
    lastFizzAt = at;
    sinceFizz = 0;
    fizzes += 1;
    sound.noiseHit(0.06, {
      filter: 'bandpass',
      freq: 1200 + speed * 3200,
      volume: 0.05 + speed * 0.07,
    });
    if (fizzes % 4 === 0) sound.tone(900 + speed * 900, 0.03, { type: 'square', volume: 0.04 });
  };

  const addPoint = (raw: [number, number], at: number) => {
    const point: Point = [clampReach(raw[0]), clampReach(raw[1])];
    const last = drawing.at(-1);
    const step = last ? Math.hypot(point[0] - last[0], point[1] - last[1]) : 0;
    if (last && step < MIN_STEP) return;
    drawing.push(point);
    sinceFizz += step;
    sinceSpark += step;
    redraw();
    if (sinceSpark >= SPARK_EVERY) {
      sinceSpark = 0;
      spark(point);
    }
    fizz(at);
  };

  const startStroke = (event: PointerEvent, at: number) => {
    phase = 'draw';
    strokeId = event.pointerId;
    capture(board, event);
    wrap.classList.replace('show', 'draw');
    setCue('Draw it!', 'Lift your finger to finish', 'jolt');
    shockwave(event.clientX, event.clientY, '#4dd8ff', 120);
    sound.tone(900, 0.2, { type: 'sine', volume: 0.2, slide: 0.35 });
    sound.tone(420, 0.14, { type: 'triangle', volume: 0.18, slide: 1.8 });
    buzz(20);
    lastFizzAt = at;
    addPoint(svgPoint(board, event), at);
  };

  const onDown = (event: PointerEvent) => {
    event.preventDefault();
    const at = ctx.now();
    // Only one stroke counts: any touch once it's begun, or before the shape shows, does nothing.
    if (phase !== 'show' || at < ctx.startsAt || at >= ctx.endsAt) return;
    startStroke(event, at);
  };

  const onMove = (event: PointerEvent) => {
    if (phase !== 'draw' || event.pointerId !== strokeId) return;
    addPoint(svgPoint(board, event), ctx.now());
  };

  const onUp = (event: PointerEvent) => {
    if (phase === 'draw' && event.pointerId === strokeId) finish();
  };

  // ------------------------------------------------------------ the reveal

  /** Thin lines from points along the shape to the nearest bit of the drawing, drawn in one by one. */
  const drawWhiskers = () => {
    if (drawing.length < 2) return;
    const samples = resample(plan.shape, plan.closed, WHISKERS);
    for (const [index, from] of samples.entries()) {
      const to = nearestOn(from, drawing, false);
      if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 1.2) continue;
      const line = svgEl('line', {
        class: 'tr-whisker',
        x1: from[0].toFixed(1),
        y1: from[1].toFixed(1),
        x2: to[0].toFixed(1),
        y2: to[1].toFixed(1),
        pathLength: 1,
      });
      line.style.setProperty('--d', `${Math.round((index / WHISKERS) * COUNT_MS)}ms`);
      whiskers.append(line);
    }
  };

  const showVerdict = (text: string, mood: 'good' | 'bad' | 'perfect') => {
    verdict.textContent = text;
    verdict.className = `tr-verdict ${mood}`;
    replay(verdict, 'slam');
  };

  const celebrate = (x: number, y: number) => {
    showVerdict('Perfect!', 'perfect');
    bigText('PERFECT!', 'good');
    flash('#2ee6a6', 0.4);
    shockwave(x, y, '#ffd23f', 380);
    burst(x, y, { count: 44, spread: 280, size: 14 });
    const [bx, by] = centerOf(board);
    burst(bx, by, { count: 30, spread: 320 });
    shake('big');
    sound.fanfare();
    sound.cheer();
    buzz([30, 40, 30, 40, 90]);
  };

  /** The score lands: cheers for a pass, a thud and a shake for a miss. */
  const land = () => {
    phase = 'done';
    scoreNumber.textContent = `${score.toFixed(1)}%`;
    replay(scoreText, 'slam');
    sound.slam();
    const good = score <= ctx.threshold;
    wrap.classList.add(good ? 'good' : 'bad');
    const [x, y] = centerOf(scoreText);
    if (score < PERFECT) {
      celebrate(x, y);
      return;
    }
    const bar = formatThreshold('trace', ctx.threshold).toLowerCase();
    if (good) {
      showVerdict(`Safe! Needed ${bar}`, 'good');
      shockwave(x, y, '#2ee6a6', 260);
      burst(x, y, { count: 24, spread: 180 });
      sound.good();
      sound.streak(4);
      buzz(30);
      return;
    }
    showVerdict(`Too far off! Needed ${bar}`, 'bad');
    if (score >= 25) floatText(x, y + 50, 'Way off!', 'bad');
    flash('#ff4d5e', 0.3);
    shake('small');
    sound.bad();
    buzz([60, 40, 60]);
  };

  /** Rolls the score up from zero, ticking as it goes, then lands it. */
  const tickCount = (at: number) => {
    const progress = Math.min(1, (at - countFrom) / COUNT_MS);
    const eased = 1 - (1 - progress) ** 3;
    scoreNumber.textContent = `${(score * eased).toFixed(1)}%`;
    const step = Math.floor(progress * 12);
    if (step > countStep) {
      countStep = step;
      sound.blip(step);
    }
    if (progress >= 1) land();
  };

  const reveal = () => {
    cue.hidden = true;
    sub.textContent = `It was ${KIND_NAMES[plan.kind]}!`;
    wrap.classList.remove('show', 'draw');
    wrap.classList.add('reveal');
    sound.whoosh();
    if (drawing.length === 0) {
      phase = 'done';
      scoreText.hidden = false;
      scoreNumber.textContent = `${score}%`;
      showVerdict('Nothing drawn!', 'bad');
      sound.bad();
      shake('small');
      return;
    }
    phase = 'count';
    countFrom = ctx.now();
    scoreText.hidden = false;
    replay(scoreText, 'pop-in');
    drawWhiskers();
  };

  function finish() {
    if (phase === 'count' || phase === 'done') return;
    if (strokeId !== null && board.hasPointerCapture(strokeId))
      board.releasePointerCapture(strokeId);
    score = traceScore(plan.shape, plan.closed, drawing);
    const path = thinPath(drawing, PATH_POINTS).map(([x, y]): Point => [round1(x), round1(y)]);
    ctx.report(score, true, undefined, path.length > 0 ? { path } : undefined);
    if (score < PERFECT) ctx.event('exact');
    reveal();
  }

  const stop = everyFrame(() => {
    const at = ctx.now();
    if (phase === 'wait' && at >= ctx.startsAt) showShape();
    if ((phase === 'show' || phase === 'draw') && at >= ctx.endsAt) finish();
    if (phase === 'count') tickCount(at);
  });

  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onUp);
  ctx.report(50, false);

  return {
    destroy() {
      stop();
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
