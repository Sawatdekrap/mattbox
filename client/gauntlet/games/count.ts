import { COUNT_ASPECT, countPlan, countScore } from '../../../src/game/gauntlet/count';
import type { CountKind, CountPlan, CountShape } from '../../../src/game/gauntlet/count';
import { formatScore } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import { keypad } from './keypad';
import './count.css';

/** The board in SVG units: 100 across, and as tall as the plan's aspect says. */
const W = 100;
const H = W * COUNT_ASPECT;
/** The shapes pop in over this long, quick enough that the flash is the same for all of them. */
const STAGGER_MS = 150;
/** How long the shapes take to poof away before the keypad slides in. */
const POOF_MS = 260;
/** On the reveal, the shapes come back for this long before the count starts. */
const BACK_MS = 300;

const MOTIONS = ['pop-in', 'slam', 'bump'];

/** Plays one of the shared motion classes, dropping the others, since the later one in style.css wins. */
function animate(element: Element, className: string): void {
  element.classList.remove(...MOTIONS);
  replay(element, className);
}

/** A five-pointed star about 100 across, centred on 0,0. */
function starPath(): string {
  const points: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 ? 20 : 48;
    const angle = (index / 10) * Math.PI * 2 - Math.PI / 2;
    points.push(
      `${(Math.cos(angle) * radius).toFixed(1)} ${(Math.sin(angle) * radius).toFixed(1)}`
    );
  }
  return `M${points.join(' L')} Z`;
}

/** Each kind about 100 across and centred on 0,0, so a shape's size is its scale on the board. */
const ART: Record<CountKind, string> = {
  circle: '<circle r="46"/>',
  square: '<rect x="-34" y="-34" width="68" height="68" rx="7"/>',
  triangle: '<path d="M0 -46 L39.8 23 L-39.8 23 Z"/>',
  star: `<path d="${starPath()}"/>`,
};

/** One shape: a flat colour with an ink outline, over an ink shadow nudged down and right. */
function drawShape(shape: CountShape, index: number, count: number): SVGGElement {
  const node = svgEl('g', {
    class: 'hc-shape',
    transform: `translate(${(shape.x * W).toFixed(2)} ${(shape.y * H).toFixed(2)})`,
  });
  const body = svgEl('g', { class: 'hc-body' });
  body.style.setProperty('--d', `${Math.round((index / Math.max(1, count - 1)) * STAGGER_MS)}ms`);
  const turn = `rotate(${shape.angle}) scale(${shape.size})`;
  const nudge = (shape.size * 7).toFixed(2);
  const shadow = svgEl('g', {
    class: 'hc-shadow',
    transform: `translate(${nudge} ${nudge}) ${turn}`,
  });
  shadow.append(...svgShapes(ART[shape.kind]));
  const face = svgEl('g', { class: 'hc-face', transform: turn, fill: shape.color });
  face.append(...svgShapes(ART[shape.kind]));
  body.append(shadow, face);
  node.append(body);
  return node;
}

/** The order the reveal counts in: top to bottom in rough rows, left to right along each. */
function readingOrder(shapes: readonly CountShape[]): number[] {
  const row = (shape: CountShape) => Math.round(shape.y * 7);
  return shapes
    .map((_, index) => index)
    .sort((a, b) => row(shapes[a]) - row(shapes[b]) || shapes[a].x - shapes[b].x);
}

/**
 * Head Count: shapes flash up for a moment and vanish. Players punch in how many they saw, then
 * the shapes come back and are counted out loud, one by one. The furthest off loses.
 */
export function runCount(
  ctx: GameContext,
  plan: CountPlan = countPlan(ctx.seed, ctx.level)
): RunningGame {
  const actual = plan.shapes.length;
  const flashAt = ctx.startsAt;
  const goneAt = flashAt + STAGGER_MS + plan.flashMs;
  const entryAt = goneAt + POOF_MS;

  const drawing = svg(
    `<svg viewBox="0 0 ${W} ${H}"><rect class="hc-bg" x="1" y="1" width="${W - 2}" height="${H - 2}" rx="5"/></svg>`,
    'hc-board'
  );
  const layer = svgEl('g');
  drawing.append(layer);
  const nodes = plan.shapes.map((shape, index) => drawShape(shape, index, actual));

  const fuse = el('div', 'hc-fuse', el('span', '', 'Count!'), el('i'));
  fuse.style.setProperty('--ms', `${plan.flashMs}ms`);
  fuse.hidden = true;
  const tally = el('div', 'hc-tally');
  const verdict = el('div', 'hc-verdict');
  const top = el('div', 'hc-top', fuse, tally, verdict);
  const boardWrap = el('div', 'hc-boardwrap', drawing);
  const ready = el(
    'div',
    'hc-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Count the shapes!')
  );

  const readout = el('div', 'hc-readout empty', '?');
  const keys = keypad({
    maxDigits: 3,
    onChange(value) {
      readout.textContent = value || '?';
      readout.classList.toggle('empty', !value);
      animate(readout, 'bump');
    },
    onEnter: value => lockIn(value),
  });
  keys.setEnabled(false);
  const entry = el(
    'div',
    'hc-entry',
    el('div', 'hc-ask', 'How many?'),
    readout,
    keys.element,
    el('div', 'hc-hint', 'Tap ✓ to lock it in')
  );
  entry.hidden = true;

  const wrap = el('div', 'hc', top, boardWrap, ready, entry);
  ctx.stage.append(wrap);

  let phase: 'wait' | 'flash' | 'gone' | 'entry' | 'reveal' = 'wait';
  let locked = false;
  let guess: number | null = null;
  let score = 100;
  let revealAt = 0;
  let counted = 0;
  let order: number[] = [];
  let stepMs = 60;

  const startFlash = () => {
    phase = 'flash';
    ready.hidden = true;
    fuse.hidden = false;
    replay(fuse, 'hc-burn');
    layer.replaceChildren(...nodes);
    flash('#fff8ec', 0.3);
    sound.tick();
    sound.tone(1600, 0.12, { type: 'triangle', volume: 0.18, slide: 0.6 });
    buzz(15);
  };

  const poof = () => {
    phase = 'gone';
    fuse.hidden = true;
    drawing.classList.add('poof');
    const [x, y] = centerOf(boardWrap);
    burst(x, y, { count: 18, colors: ['#fff8ec', '#c9a7ff', '#4dd8ff'], spread: 180, size: 10 });
    sound.tone(820, 0.22, { type: 'triangle', volume: 0.25, slide: 0.3 });
  };

  const showEntry = () => {
    phase = 'entry';
    boardWrap.hidden = true;
    entry.hidden = false;
    replay(entry, 'hc-slide');
    animate(readout, 'pop-in');
    keys.setEnabled(true);
    sound.blip(7);
    buzz(10);
  };

  const showVerdict = (text: string, mood: 'good' | 'bad' | 'exact') => {
    verdict.textContent = text;
    verdict.className = `hc-verdict ${mood}`;
    replay(verdict, 'slam');
  };

  const celebrate = (x: number, y: number) => {
    showVerdict(`You said ${guess}: Exact!`, 'exact');
    ctx.event('exact');
    bigText('EXACT!', 'good');
    flash('#2ee6a6', 0.35);
    shockwave(x, y, '#ffd23f', 360);
    burst(x, y, { count: 40, spread: 260, size: 14 });
    const [bx, by] = centerOf(boardWrap);
    burst(bx, by, { count: 30, spread: 320 });
    shake('big');
    sound.fanfare();
    buzz([30, 40, 30, 40, 80]);
  };

  const finale = () => {
    tally.textContent = `${actual}!`;
    animate(tally, 'slam');
    sound.slam();
    const [x, y] = centerOf(tally);
    if (guess === null) {
      showVerdict('No guess!', 'bad');
      sound.bad();
      shake('small');
      return;
    }
    if (score === 0) {
      celebrate(x, y);
      return;
    }
    showVerdict(
      `You said ${guess}: ${formatScore('count', score)}`,
      score <= ctx.threshold ? 'good' : 'bad'
    );
    floatText(x, y + 40, guess > actual ? 'Too many!' : 'Too few!', 'cool');
    if (score <= ctx.threshold) {
      sound.good();
      burst(x, y, { count: 20, spread: 160 });
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  const tickReveal = (time: number) => {
    const due = Math.min(actual, Math.floor((time - revealAt - BACK_MS) / stepMs) + 1);
    if (due <= counted) return;
    while (counted < due) {
      nodes[order[counted]].querySelector('.hc-body')?.classList.add('counted');
      counted += 1;
    }
    tally.textContent = String(counted);
    animate(tally, 'bump');
    sound.blip(Math.round((counted / Math.max(1, actual)) * 14));
    if (counted === actual) finale();
  };

  /** Brings the shapes back, dimmed, ready to be counted out one by one. */
  const startReveal = () => {
    phase = 'reveal';
    revealAt = ctx.now();
    order = readingOrder(plan.shapes);
    stepMs = Math.min(90, Math.max(25, 900 / Math.max(1, actual)));
    ready.hidden = true;
    fuse.hidden = true;
    entry.hidden = true;
    boardWrap.hidden = false;
    wrap.classList.add('reveal');
    layer.replaceChildren(...nodes);
    drawing.classList.remove('poof');
    drawing.classList.add('back');
    tally.textContent = '0';
    animate(tally, 'pop-in');
    sound.whoosh();
  };

  function lockIn(value: string) {
    if (locked) return;
    locked = true;
    keys.setEnabled(false);
    guess = value ? Number(value) : null;
    score = countScore(guess, actual);
    if (guess === null) ctx.report(100, true);
    else ctx.report(score, true, undefined, { guess });
    startReveal();
  }

  const stop = everyFrame(() => {
    const time = ctx.now();
    if (phase === 'wait' && time >= flashAt) startFlash();
    if (phase === 'flash' && time >= goneAt) poof();
    if (phase === 'gone' && time >= entryAt) showEntry();
    if (!locked && time >= ctx.endsAt) lockIn(keys.value());
    if (phase === 'reveal' && counted < actual) tickReveal(time);
  });

  ctx.report(100, false);

  return {
    destroy() {
      stop();
    },
  };
}
