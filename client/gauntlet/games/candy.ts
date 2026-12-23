import {
  CANDY_KNOCK,
  CANDY_SETTLE_MS,
  CANDY_SPILL_MS,
  CANDY_TARGET,
  candyPlan,
  candyScore,
  lidAt,
} from '../../../src/game/gauntlet/minigames';
import type { CandyPlan } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl } from '../common';
import { burst, centerOf, floatText, shake } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';

const CANDY_COLORS = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#ff8a3d'];
const COLUMNS = 10;
const R = 6.4;

/** Where each candy settles in the jar: rows from the bottom, a little jumbled. */
function spots(): [number, number][] {
  const out: [number, number][] = [];
  for (let index = 0; index < CANDY_TARGET; index += 1) {
    const row = Math.floor(index / COLUMNS);
    const column = index % COLUMNS;
    const jiggle = ((index * 37) % 7) - 3;
    out.push([
      40 + column * 13 + (row % 2) * 6 + jiggle * 0.4,
      236 - row * 11.5 + (((index * 13) % 5) - 2) * 0.5,
    ]);
  }
  return out;
}

/**
 * Candy Jar: every tap drops one candy in. The jar counts as done once it has sat at 100 for a
 * moment. Every candy past 100 spills and adds a whole second, which runs down before the jar
 * counts as done. The lid rattles, then slams shut now and then: a tap on it bounces off and knocks
 * a candy out. Fastest full jar wins. The jar starts empty, except in the tutorial, which has no
 * time for a hundred taps.
 */
export function runCandy(
  ctx: GameContext,
  plan: CandyPlan = candyPlan(ctx.seed, ctx.level),
  startWith = 0
): RunningGame {
  const drawing = svg(
    `<svg viewBox="0 0 200 270">
      <g class="cj-lidg"><rect x="56" y="18" width="88" height="22" rx="7" class="cj-lid"/>
        <rect x="90" y="10" width="20" height="10" rx="4" class="cj-lid"/></g>
      <path class="cj-glass" d="M48 44 H152 V58 Q182 70 182 104 V236 Q182 262 156 262 H44 Q18 262 18 236 V104 Q18 70 48 58 Z"/>
      <line class="cj-mark" x1="26" x2="174" y1="122" y2="122"/>
    </svg>`,
    'cj-jar'
  );
  const candies = svgEl('g');
  const shine = svgEl('path', { class: 'cj-shine', d: 'M36 110 Q34 160 40 220' });
  drawing.insertBefore(candies, drawing.querySelector('.cj-mark'));
  drawing.append(shine);

  const count = el('b', '', String(startWith));
  const counter = el('div', 'cj-count', count, el('span', '', `/${CANDY_TARGET}`));
  const spill = el('div', 'cj-spill', el('span', '', 'Spilled! Wait…'), el('i'));
  spill.hidden = true;
  const verdict = el('div', 'cj-verdict');
  const hint = el('div', 'cj-hint', 'Tap tap tap!');
  const wrap = el('div', 'cj', counter, el('div', 'cj-stage', drawing, spill), verdict, hint);
  ctx.stage.append(wrap);

  const places = spots();
  let total = startWith;
  let fullAt = 0;
  let lastTapAt = 0;
  let spillUntil = 0;
  let spillTotal = 0;
  let spilled = 0;
  let knocked = 0;
  let done = false;
  let lid: 'open' | 'warn' | 'shut' = 'open';
  /** The candies in the jar, in the order they went in, so a knock takes out the top one. */
  const inJar: SVGGElement[] = [];

  const addCandy = (index: number) => {
    const over = index >= CANDY_TARGET;
    // Spilled candies start at the jar's mouth and tumble over the side.
    const [x, y] = over ? [100, 40] : places[index];
    const candy = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    const side = index % 2 ? 'right' : 'left';
    const motion = svgEl('g', { class: over ? `cj-candy spilled ${side}` : 'cj-candy' });
    motion.append(
      svgEl('circle', { r: R, fill: CANDY_COLORS[index % CANDY_COLORS.length] }),
      svgEl('circle', { r: R * 0.32, cx: -R * 0.35, cy: -R * 0.35, class: 'gloss' })
    );
    candy.append(motion);
    candies.append(candy);
    if (over) setTimeout(() => candy.remove(), 700);
    else inJar.push(candy);
  };

  /** A candy that bounced off the shut lid, tumbling away. */
  const bounceOff = (index: number) => {
    const candy = svgEl('g', { transform: 'translate(100 14)' });
    const side = index % 2 ? 'right' : 'left';
    const motion = svgEl('g', { class: `cj-candy spilled ${side}` });
    motion.append(
      svgEl('circle', { r: R, fill: CANDY_COLORS[index % CANDY_COLORS.length] }),
      svgEl('circle', { r: R * 0.32, cx: -R * 0.35, cy: -R * 0.35, class: 'gloss' })
    );
    candy.append(motion);
    drawing.append(candy);
    setTimeout(() => candy.remove(), 700);
  };

  /** A tap on the shut lid: it clonks, and the top candy jumps out of the jar. */
  const knock = (event: PointerEvent, time: number) => {
    knocked += 1;
    lastTapAt = time;
    bounceOff(total + knocked);
    const lost = Math.min(CANDY_KNOCK, total);
    for (let index = 0; index < lost; index += 1) {
      total -= 1;
      if (inJar.length > total) inJar.pop()?.remove();
    }
    if (total < CANDY_TARGET) {
      fullAt = 0;
      counter.classList.remove('full');
      hint.textContent = 'Tap tap tap!';
    }
    count.textContent = String(total);
    counter.classList.toggle('over', total > CANDY_TARGET);
    replay(count, 'bump');
    replay(drawing, 'shake');
    floatText(event.clientX, event.clientY, lost ? `−${lost}` : 'Clonk!', 'bad');
    sound.clank();
    buzz(30);
    ctx.report(candyScore(null, total), false, total, { spilled });
  };

  const setLid = (next: 'open' | 'warn' | 'shut') => {
    if (next === lid) return;
    wrap.classList.remove(`lid-${lid}`);
    lid = next;
    wrap.classList.add(`lid-${lid}`);
    if (lid === 'warn') sound.tick();
    if (lid === 'shut') {
      sound.thud();
      buzz(20);
    }
    if (lid === 'open') sound.whoosh();
  };

  const finish = (finishMs: number | null) => {
    done = true;
    hint.hidden = true;
    spill.hidden = true;
    setLid('open');
    const score = candyScore(finishMs, total);
    ctx.report(score, true, total, { spilled });
    const good = finishMs !== null && score <= ctx.threshold;
    if (finishMs === null) {
      verdict.textContent = `Time! ${Math.min(total, CANDY_TARGET)}/${CANDY_TARGET}`;
    } else {
      const extra = spilled ? ` (${spilled} spilled)` : '';
      verdict.textContent = `Done in ${score.toFixed(2)}s${extra}`;
    }
    replay(verdict, 'slam');
    drawing.classList.add(good ? 'good' : 'off');
    if (good) {
      sound.good();
      const [x, y] = centerOf(drawing);
      burst(x, y, { count: 30, spread: 200 });
    } else {
      sound.bad();
      shake('small');
    }
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    if (done || time < ctx.startsAt) return;
    if (lidAt(plan, time - ctx.startsAt) === 'shut') {
      knock(event, time);
      return;
    }
    addCandy(total);
    total += 1;
    lastTapAt = time;
    count.textContent = String(total);
    counter.classList.toggle('over', total > CANDY_TARGET);
    replay(count, 'bump');
    if (total === CANDY_TARGET / 2) ctx.event('half');
    if (total === CANDY_TARGET) {
      fullAt = time;
      ctx.event('full');
      sound.chord();
      hint.textContent = 'Hands off!';
      counter.classList.add('full');
      const [x, y] = centerOf(drawing);
      burst(x, y - 60, { count: 20, spread: 140 });
    } else if (total > CANDY_TARGET) {
      spilled += 1;
      spillUntil = Math.max(spillUntil, time) + CANDY_SPILL_MS;
      spillTotal = spillUntil - time;
      spill.hidden = false;
      replay(spill, 'pop-in');
      replay(drawing, 'shake');
      shake('small');
      floatText(event.clientX, event.clientY, '+1s', 'bad');
      sound.spill();
      buzz(60);
      ctx.event('spill', spilled);
    } else {
      sound.candyDrop(total / CANDY_TARGET);
    }
    ctx.report(candyScore(null, total), false, total, { spilled });
  };

  const stop = everyFrame(() => {
    if (done) return;
    const time = ctx.now();
    if (time >= ctx.startsAt) setLid(lidAt(plan, time - ctx.startsAt));
    if (spillUntil > time) {
      spill.style.setProperty('--left', String((spillUntil - time) / Math.max(1, spillTotal)));
    } else if (!spill.hidden) {
      spill.hidden = true;
    }
    const full = total >= CANDY_TARGET;
    // Done once the jar has sat full for a moment and any spill penalty has run down.
    const settled = time >= lastTapAt + CANDY_SETTLE_MS && time >= spillUntil;
    if (full && settled) {
      finish(Math.max(fullAt, spillUntil) - ctx.startsAt);
    } else if (time >= ctx.endsAt) {
      finish(full ? Math.min(ctx.endsAt, Math.max(fullAt, spillUntil)) - ctx.startsAt : null);
    }
  });

  wrap.addEventListener('pointerdown', onTap);
  for (let index = 0; index < startWith; index += 1) addCandy(index);
  ctx.report(candyScore(null, total), false, total);

  return {
    destroy() {
      stop();
    },
  };
}
