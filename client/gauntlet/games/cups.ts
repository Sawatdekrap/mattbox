import {
  cupSlotsAt,
  cupSpotsAt,
  cupsPlan,
  cupsScore,
  swapAt,
} from '../../../src/game/gauntlet/cups';
import type { CupsPlan } from '../../../src/game/gauntlet/cups';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame, svgPoint } from './context';
import type { GameContext, RunningGame } from './context';
import './cups.css';

/** The table in SVG units. The row of cups spans the full width. */
const W = 100;
const H = 112;
/** Where the cups' mouths sit on the felt. */
const TABLE_Y = 82;
/** How wide a cup's drawing is at the mouth, in its own units. */
const CUP_W = 29;
/** The ball's cup drops back over it this long before the first swap. */
const DROP_BEFORE_MS = 380;
/** How long a cup takes to drop onto the felt once let go, as cups.css times it. */
const DROP_MS = 200;
/** How long a cup squashes and wobbles after it lands. */
const LAND_MS = 220;
/** On a reveal, how long after the picked cup the rest go up. */
const REST_AFTER_MS = 520;

/** A plastic cup, upside down, with its mouth on 0,0: a band, a rim, a shine and a flat top. */
const CUP_ART = `<path class="cs-body" d="M-13 0 L-9 -28 Q-9 -30 -7 -30 H7 Q9 -30 9 -28 L13 0 Z"/>
  <path class="cs-band" d="M-12.1 -6 H12.1 L11.4 -11 H-11.4 Z"/>
  <ellipse class="cs-top" cx="0" cy="-29.4" rx="7.4" ry="1.7"/>
  <path class="cs-shine" d="M-6 -25 L-8.4 -14"/>
  <rect class="cs-rim" x="-14.5" y="-3.2" width="29" height="4.2" rx="2.1"/>`;
const BALL_ART = `<circle class="cs-ball" cx="0" cy="-7.4" r="7.4"/>
  <circle class="cs-glint" cx="-2.6" cy="-10.2" r="2.1"/>`;

/** The table: a spotlight from above, a round felt top and a striped skirt with a gold trim. */
const TABLE = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
  <path class="cs-beam" d="M36 -40 H64 L99 86 H1 Z"/>
  <path class="cs-skirt" d="M1 84 V97 A49 16 0 0 0 99 97 V84 Z"/>
  <path class="cs-trim" d="M1 91 A49 16 0 0 0 99 91"/>
  <ellipse class="cs-felt" cx="50" cy="84" rx="49" ry="16"/>
  <ellipse class="cs-ring" cx="50" cy="83" rx="42" ry="11.5"/>
</svg>`;

type Phase = 'wait' | 'show' | 'hide' | 'shuffle' | 'pick' | 'done';

interface Cup {
  /** Placed every frame: where it is on the table, and bigger when it swings to the front. */
  node: SVGGElement;
  /** Its lean and squash, every frame. */
  pose: SVGGElement;
  /** When it last landed, for a squash and wobble. */
  landedAt: number;
}

/** The squash after landing: squat, then tall, then settled. Positive is squat. */
function squashAfter(sinceMs: number): number {
  const k = sinceMs / LAND_MS;
  if (k < 0 || k >= 1) return 0;
  return (1 - k) * Math.cos(k * Math.PI * 2.5);
}

/**
 * Cup Shuffle: the shell game. The ball's cup lifts to show it, then the cups swap places along
 * arcs, one passing in front and one behind. Once they settle, tap the cup hiding the ball. The
 * first tap locks in, and every cup lifts to show where it really was.
 */
export function runCups(
  ctx: GameContext,
  plan: CupsPlan = cupsPlan(ctx.seed, ctx.level)
): RunningGame {
  const slotW = W / plan.cups;
  const scale = Math.min(1.05, (slotW * 0.86) / CUP_W);
  /** Which cup ends up in each slot, so a tap on a slot finds its cup. */
  const finalSlots = cupSlotsAt(plan);
  const cupInSlot = (slot: number) => finalSlots.indexOf(slot);

  const drawing = svg(TABLE, 'cs-table');
  const layer = svgEl('g');
  drawing.append(layer);
  const prompt = el('div', 'cs-prompt wait', 'Watch the ball!');
  const hint = el('div', 'cs-hint', 'It hides under one cup');
  const wrap = el('div', 'cs cs-waiting', drawing, el('div', 'cs-hud', prompt, hint));
  ctx.stage.append(wrap);

  let ball: SVGGElement | undefined;
  const cups: Cup[] = Array.from({ length: plan.cups }, (_, index) => {
    const node = svgEl('g', { class: 'cs-cup' });
    const enter = svgEl('g', { class: 'cs-in' });
    enter.style.setProperty('--d', `${index * 80}ms`);
    const pose = svgEl('g');
    const bob = svgEl('g', { class: 'cs-bob' });
    bob.style.setProperty('--d', `${index * -170}ms`);
    const lift = svgEl('g', { class: 'cs-lift' });
    lift.append(...svgShapes(CUP_ART));
    if (index === plan.ballCup) {
      ball = svgEl('g', { class: 'cs-ballg' });
      ball.append(...svgShapes(BALL_ART));
      bob.append(ball);
    }
    bob.append(lift);
    pose.append(bob);
    enter.append(svgEl('ellipse', { class: 'cs-shadow', cx: 0, cy: 0.6, rx: 15, ry: 3.4 }), pose);
    node.append(enter);
    layer.append(node);
    return { node, pose, landedAt: -Infinity };
  });
  const ballNode = ball!;

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let phase: Phase = 'wait';
  let nextSwap = 0;
  let nextLand = 0;
  /** The order the cups are drawn in, back to front. They start in the order they were made. */
  let order = cups.map((_, index) => index).join(',');

  const say = (text: string, tone: string, small = '') => {
    prompt.textContent = text;
    prompt.className = `cs-prompt ${tone}`;
    replay(prompt, 'slam');
    hint.textContent = small;
  };

  const lift = (cup: number) => {
    cups[cup].node.classList.add('up');
    sound.tone(420, 0.14, { type: 'triangle', volume: 0.28, slide: 2.2 });
  };

  const hopBall = () => {
    replay(ballNode, 'hop');
    later(() => sound.plink(8), 120);
  };

  // ------------------------------------------------------------ drawing

  /** Puts every cup where the plan says it is now, and draws the ones in front last. */
  const render = (time: number) => {
    const ms = Math.max(0, time - ctx.startsAt);
    const spots = cupSpotsAt(plan, ms);
    const live = swapAt(plan, ms);
    const swap = live ? plan.swaps[live.index] : undefined;
    const arc = swap ? Math.min(14, Math.abs(swap.b - swap.a) * slotW * 0.32) : 0;
    for (const [index, spot] of spots.entries()) {
      const cup = cups[index];
      const squash = squashAfter(time - cup.landedAt);
      const stretch = Math.abs(spot.lean);
      const x = (spot.x + 0.5) * slotW;
      const y = TABLE_Y + spot.depth * arc * (spot.depth > 0 ? 0.6 : 0.5);
      const size = scale * (1 + 0.14 * spot.depth);
      cup.node.setAttribute(
        'transform',
        `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${size.toFixed(3)})`
      );
      const sx = 1 + 0.16 * squash - 0.1 * stretch;
      const sy = 1 - 0.2 * squash + 0.14 * stretch;
      cup.pose.setAttribute(
        'transform',
        `rotate(${(spot.lean * 16).toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`
      );
    }
    const back = spots.map((_, index) => index).sort((a, b) => spots[a].depth - spots[b].depth);
    const key = back.join(',');
    if (key !== order) {
      order = key;
      for (const index of back) layer.append(cups[index].node);
    }
  };

  // ------------------------------------------------------------ the show and the shuffle

  const showBall = () => {
    phase = 'show';
    wrap.classList.remove('cs-waiting');
    lift(plan.ballCup);
    later(() => {
      hopBall();
      const [x, y] = centerOf(ballNode);
      burst(x, y, { count: 14, colors: ['#ffd23f', '#fff8ec', '#ff3d7f'], spread: 110, size: 9 });
      shockwave(x, y, '#ffd23f', 160);
      buzz(20);
    }, 140);
    say('There it is!', 'sun', 'Keep your eye on it');
  };

  const hideBall = () => {
    phase = 'hide';
    cups[plan.ballCup].node.classList.remove('up');
    later(() => {
      cups[plan.ballCup].landedAt = ctx.now();
      sound.thud();
      buzz(25);
    }, DROP_MS);
    say('Watch closely…', 'wait', '');
  };

  const startShuffle = () => {
    phase = 'shuffle';
    // The ball rides along under its cup, and can peek out as the cups swing and lean. Hide it
    // until they stop, so only following the cups finds it.
    ballNode.classList.add('cs-hidden');
    wrap.classList.add('cs-shuffle');
    say('Shuffle!', 'hot', 'Keep your eye on it');
    sound.whoosh();
  };

  /** A whoosh as each swap sets off, pitched by how fast it is. */
  const onSwap = (index: number) => {
    const swap = plan.swaps[index];
    const seconds = Math.max(0.12, swap.ms / 1000);
    sound.noiseHit(seconds, {
      filter: 'bandpass',
      freq: 500,
      sweep: 3200,
      volume: 0.24,
      swell: true,
    });
    buzz(6);
  };

  /** A plastic clack as the pair lands, a little higher each time, and a squash. */
  const onLand = (index: number, time: number) => {
    const swap = plan.swaps[index];
    const slots = cupSlotsAt(plan, swap.atMs + swap.ms);
    for (const slot of [swap.a, swap.b]) cups[slots.indexOf(slot)].landedAt = time;
    sound.tone(260 * 2 ** (index / 18), 0.07, { type: 'triangle', volume: 0.32, slide: 0.55 });
    sound.noiseHit(0.04, { filter: 'lowpass', freq: 1800, volume: 0.18 });
    buzz(10);
  };

  const askPick = () => {
    phase = 'pick';
    ballNode.classList.remove('cs-hidden');
    wrap.classList.remove('cs-shuffle');
    wrap.classList.add('cs-pick');
    say('Pick a cup!', 'hot pulse', 'Tap the one hiding the ball');
    sound.go();
    buzz(40);
  };

  const shuffle = (time: number) => {
    const ms = time - ctx.startsAt;
    while (nextSwap < plan.swaps.length && ms >= plan.swaps[nextSwap].atMs) {
      onSwap(nextSwap);
      nextSwap += 1;
    }
    while (nextLand < nextSwap) {
      const swap = plan.swaps[nextLand];
      if (ms < swap.atMs + swap.ms) break;
      onLand(nextLand, time);
      nextLand += 1;
    }
    if (ms >= plan.pickFromMs) askPick();
  };

  // ------------------------------------------------------------ the pick

  /** Lifts every cup still down, one after another. */
  const liftTheRest = () => {
    let delay = 0;
    for (const [index, cup] of cups.entries()) {
      if (cup.node.classList.contains('up')) continue;
      later(() => lift(index), delay);
      delay += 90;
    }
  };

  const found = () => {
    ctx.event('found');
    say('Found it!', 'good', 'Sharp eyes!');
    hopBall();
    later(() => {
      const [x, y] = centerOf(ballNode);
      shockwave(x, y, '#ffd23f', 340);
      burst(x, y, { count: 40, spread: 240, size: 14 });
      bigText('FOUND IT!', 'good');
      flash('#2ee6a6', 0.35);
      shake('small');
      sound.fanfare();
      sound.good();
      buzz([30, 40, 30, 40, 90]);
    }, 160);
  };

  /** The wrong cup comes up empty, then the real one gives the ball away. */
  const missed = (picked: number) => {
    cups[picked].node.classList.add('cs-wrong');
    say('Nope!', 'bad', 'It was under that one');
    later(() => {
      const [x, y] = centerOf(cups[picked].node);
      floatText(x, y - 40, 'Empty!', 'bad');
      bigText('NOPE!', 'bad');
      flash('#ff4d5e', 0.4);
      shake('big');
      sound.bad();
      buzz([80, 40, 80]);
    }, 140);
    later(() => {
      cups[plan.ballCup].node.classList.add('cs-here');
      lift(plan.ballCup);
      hopBall();
      sound.tone(392, 0.5, { type: 'sawtooth', volume: 0.12, slide: 0.7 });
    }, 420);
  };

  const lockIn = (slot: number) => {
    phase = 'done';
    wrap.classList.remove('cs-pick');
    const score = cupsScore(plan, slot);
    ctx.report(score, true, undefined, { picked: slot });
    const picked = cupInSlot(slot);
    cups[picked].node.classList.add('cs-picked');
    lift(picked);
    if (score === 1) found();
    else missed(picked);
    later(liftTheRest, REST_AFTER_MS + (score === 1 ? 0 : 400));
  };

  const timeUp = () => {
    phase = 'done';
    ballNode.classList.remove('cs-hidden');
    wrap.classList.remove('cs-pick', 'cs-shuffle');
    ctx.report(0, true);
    say('Too slow!', 'bad', 'It was under that one');
    cups[plan.ballCup].node.classList.add('cs-here');
    lift(plan.ballCup);
    hopBall();
    later(liftTheRest, REST_AFTER_MS);
    sound.bad();
    shake('small');
    buzz(80);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    if (phase !== 'pick' || ctx.now() >= ctx.endsAt) return;
    const [x] = svgPoint(drawing, event);
    lockIn(Math.min(plan.cups - 1, Math.max(0, Math.floor(x / slotW))));
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    if (phase === 'wait' && ms >= 0) showBall();
    if (phase === 'show' && ms >= plan.showMs - DROP_BEFORE_MS) hideBall();
    if (phase === 'hide' && ms >= plan.showMs) startShuffle();
    if (phase === 'shuffle') shuffle(time);
    if (phase !== 'done' && time >= ctx.endsAt) timeUp();
    render(time);
  });

  wrap.addEventListener('pointerdown', onTap);
  ctx.report(0, false);

  return {
    destroy() {
      stop();
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
