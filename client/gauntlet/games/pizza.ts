import { formatScore, isHard } from '../../../src/game/gauntlet/minigames';
import {
  addTopping,
  BIN_MS,
  lineLabel,
  orderOf,
  pizzaPlan,
  pizzaScore,
  startPizza,
  TOPPING_NAMES,
} from '../../../src/game/gauntlet/pizza';
import type { PizzaOrder, PizzaPlan, PizzaState, Topping } from '../../../src/game/gauntlet/pizza';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './pizza.css';

/** Pieces of a topping each portion scatters on the pizza. */
const PIECES = 3;
/** How much bigger pieces are on the pizza than in the art. */
const PIECE_SCALE = 1.45;
/** How far from the middle pieces land, in the pizza's units: inside the cheese. */
const SPREAD = 60;
/** Pieces try to land at least this far apart, so each portion can be seen. */
const PIECE_GAP = 24;
/** A fresh base slides in over this long, landing just as taps count again. */
const ARRIVE_MS = 280;
/** How long a pizza takes to leave, served or binned, as pizza.css times it. */
const LEAVE_MS = 700;
const CHEERS = ['ORDER UP!', 'BELLISSIMA!', 'MAMMA MIA!', 'PERFETTO!', 'DELIZIOSO!', 'MAGNIFICO!'];

/** Each topping, about 22 across, centred on 0,0. Drawn rather than typed: food emoji vary by phone. */
const ART: Record<Topping, string> = {
  pepperoni: `<circle class="pz-o" r="10" fill="#d9342b"/>
    <circle r="1.7" fill="#8e1b17" cx="-3.5" cy="-3"/><circle r="1.4" fill="#8e1b17" cx="4" cy="-1"/>
    <circle r="1.5" fill="#8e1b17" cx="-0.5" cy="5"/><path class="pz-hi" d="M-6 -6 Q-3 -8.5 0 -8.5"/>`,
  mushroom: `<path class="pz-o" fill="#f2e3c6" d="M-11 1 Q-11 -10 0 -10 Q11 -10 11 1 Q8 2.5 4.5 2 L4.5 8 Q0 10.5 -4.5 8 L-4.5 2 Q-8 2.5 -11 1 Z"/>
    <path fill="#b98a5e" d="M-9.5 0 Q-9 -8 0 -8.5 Q9 -8 9.5 0 Q0 -3 -9.5 0 Z"/>`,
  olive: `<path class="pz-o" fill="#2f2a3d" fill-rule="evenodd" d="M-7.5 0 A7.5 7.5 0 1 0 7.5 0 A7.5 7.5 0 1 0 -7.5 0 Z M-3 0 A3 3 0 1 0 3 0 A3 3 0 1 0 -3 0 Z"/>
    <path class="pz-hi" d="M-4.5 -4.5 Q-2 -6.5 1 -6.2"/>`,
  pepper: `<path class="pz-o" fill="#3dbb4a" fill-rule="evenodd" d="M-10 -1 Q-10 -9 -2 -9.5 Q2 -11 7 -8 Q11 -4.5 10 1.5 Q9.5 9 2 9.5 Q-3 11 -7 8 Q-11 4.5 -10 -1 Z M-5.5 -0.5 Q-5 -5 -1 -5.2 Q5 -5.5 5.5 -0.5 Q5.5 5 1 5.2 Q-5 5.5 -5.5 -0.5 Z"/>`,
  pineapple: `<path class="pz-o" fill="#ffd23f" d="M0 9 L-10 -4 Q0 -10.5 10 -4 Z"/>
    <path fill="#f0a020" d="M-10 -4 Q0 -10.5 10 -4 L8.4 -2 Q0 -7.5 -8.4 -2 Z"/>
    <path class="pz-mark" d="M-3 0 L0 4 M3 0 L0 4"/>`,
  basil: `<path class="pz-o" fill="#2e9e4f" d="M-11 5 Q-8 -8 9 -9 Q11 -6 9.5 -1.5 Q3 10 -11 5 Z"/>
    <path class="pz-mark" d="M-9 4 Q0 -1 8 -7.5"/>`,
  onion: `<path class="pz-o" fill="#c77fe0" d="M-11 3.5 A11 11 0 0 1 11 3.5 L6.5 3.5 A6.5 6.5 0 0 0 -6.5 3.5 Z"/>
    <path fill="#f3dcff" d="M-8.8 3.5 A8.8 8.8 0 0 1 8.8 3.5 L7.6 3.5 A7.6 7.6 0 0 0 -7.6 3.5 Z"/>`,
  ham: `<rect class="pz-o" fill="#ff9bb5" x="-9" y="-7.5" width="18" height="15" rx="3.5" transform="rotate(-8)"/>
    <path fill="#ffd9e3" d="M-6 -1 Q-1 -4 6 -2 L6 1 Q-1 -1 -6 2 Z" transform="rotate(-8)"/>`,
  tomato: `<circle class="pz-o" r="9.5" fill="#ff5a3c"/>
    <path fill="#ffa07a" d="M-1 -1 L-6.5 -4 Q-6 -7 -2 -7 Z M1 -1 L6.5 -4 Q6 -7 2 -7 Z M0 1.5 L-4 6 Q0 8 4 6 Z"/>
    <circle r="1.8" fill="#ffe7a8"/>`,
  anchovy: `<path class="pz-o" fill="#8fa3b8" d="M-12 0 Q-4 -5.5 6 -2 L11.5 -5.5 L10.5 0 L11.5 5.5 L6 2 Q-4 5.5 -12 0 Z"/>
    <path class="pz-mark" d="M-8 0 Q0 -1 6 0"/><circle r="1.1" fill="#15122b" cx="-8" cy="-1"/>`,
};

/** The base: a golden crust, sauce with a wavy edge, and a blob of melted cheese, 200 across. */
const BASE_ART = `<circle class="pz-shadow" cx="3" cy="7" r="97"/>
  <circle class="pz-crust" r="96"/>
  <circle class="pz-crust-hi" r="88"/>
  <path class="pz-sauce" d="M0 -80 Q14 -84 26 -76 Q40 -76 50 -63 Q64 -58 68 -43 Q80 -32 78 -16 Q85 0 78 16 Q80 32 68 43 Q64 58 50 63 Q40 76 26 76 Q14 84 0 80 Q-14 84 -26 76 Q-40 76 -50 63 Q-64 58 -68 43 Q-80 32 -78 16 Q-85 0 -78 -16 Q-80 -32 -68 -43 Q-64 -58 -50 -63 Q-40 -76 -26 -76 Q-14 -84 0 -80 Z"/>
  <path class="pz-cheese" d="M-6 -70 Q18 -74 34 -60 Q58 -56 62 -32 Q76 -12 66 10 Q70 34 50 46 Q40 66 14 64 Q-6 76 -26 62 Q-52 60 -58 38 Q-74 22 -66 -2 Q-72 -26 -54 -40 Q-44 -64 -6 -70 Z"/>
  <path class="pz-melt" d="M-30 -44 Q-18 -54 -4 -52 M30 30 Q42 22 46 8 M-40 22 Q-36 34 -26 40"/>`;

/** Lines a served pizza is cut along. */
const CUTS = '<path class="pz-cut" d="M-92 0 H92 M0 -92 V92 M-65 -65 L65 65 M-65 65 L65 -65"/>';

const f = (value: number) => value.toFixed(1);
// eslint-disable-next-line sonarjs/pseudo-random -- only where pieces land and how they lie
const random = () => Math.random();

/** A ticket line's tally: done, how many of a double or triple so far, or nothing yet. */
function tallyText(placed: number, wanted: number): string {
  if (placed >= wanted) return '✓';
  return wanted > 1 ? `${placed}/${wanted}` : '';
}

/** A small drawing of a topping, for tickets and bins. */
function toppingIcon(topping: Topping, className: string, pile = false): SVGSVGElement {
  if (!pile) return svg(`<svg viewBox="-13 -13 26 26">${ART[topping]}</svg>`, className);
  // A heap in the bin: five pieces, the back ones a little darker.
  const spots: [number, number, number][] = [
    [-13, 4, -20],
    [13, 5, 30],
    [0, 8, 160],
    [-7, -5, 80],
    [8, -5, -60],
  ];
  const heap = spots
    .map(
      ([x, y, turn]) => `<g transform="translate(${x} ${y}) rotate(${turn})">${ART[topping]}</g>`
    )
    .join('');
  return svg(`<svg viewBox="-26 -18 52 34">${heap}</svg>`, className);
}

interface Pie {
  node: SVGGElement;
  tops: SVGGElement;
  /** Where its pieces lie, so new ones can land in the gaps. */
  spots: [number, number][];
}

/**
 * Pizza Maker: an order ticket hangs up top, a pizza base sits in the middle, and the tray of
 * toppings is at the bottom. Each tap on a bin flings a portion onto the pizza, and the ticket ticks
 * it off. Match the order exactly and it's served with a ding, and the next order comes up. One
 * wrong topping, or one too many, and the pizza is flung in the bin.
 */
export function runPizza(
  ctx: GameContext,
  plan: PizzaPlan = pizzaPlan(ctx.seed, ctx.level)
): RunningGame {
  const hard = isHard(ctx.level);

  const count = el('b', 'pz-count', '0.0');
  const need = el('span', 'pz-need', `Need ${ctx.threshold}`);
  const readIt = el('span', 'pz-read', 'Read it!');
  readIt.hidden = !hard;
  const hud = el(
    'div',
    'pz-hud',
    count,
    el('div', 'pz-sub', el('span', '', 'pizzas'), need, readIt)
  );
  const rail = el('div', 'pz-rail');
  // Room on the rail for this round's longest ticket, so the pizza doesn't jump about between orders.
  rail.style.setProperty(
    '--rows',
    String(Math.max(...plan.orders.map(order => order.lines.length)))
  );
  const pizza = svg('<svg viewBox="-110 -110 220 220"></svg>', 'pz-pizza');
  const pies = svgEl('g');
  pizza.append(pies);
  const lock = el('div', 'pz-lock', el('b', '', 'BINNED!'), el('i'));
  lock.hidden = true;
  const ready = el(
    'div',
    'pz-ready',
    el('b', '', 'Get ready…'),
    el('span', '', hard ? 'Read the ticket. Toppings change!' : 'Tap the toppings on the ticket!')
  );
  const board = el('div', 'pz-board', pizza, lock, ready);
  const tray = el('div', 'pz-tray');
  const verdict = el('div', 'pz-verdict');
  const wrap = el('div', 'pz', hud, rail, board, tray, verdict);
  wrap.classList.toggle('hard', hard);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let state: PizzaState = startPizza();
  let pie: Pie | null = null;
  let ticket: HTMLElement | null = null;
  let shownTray: Topping[] = [];
  let lastScore = 0;
  let started = false;
  let done = false;
  let safe = false;
  let locked = false;

  // ------------------------------------------------------------ tickets

  /** A ticket for an order: its number, then a line per topping with a tally to tick off. */
  const makeTicket = (order: PizzaOrder, index: number, next: boolean): HTMLElement => {
    const lines = order.lines.map(line => {
      const row = el(
        'li',
        'pz-line',
        el('span', 'pz-label', lineLabel(line)),
        el('b', 'pz-tally', line.count > 1 ? `0/${line.count}` : '')
      );
      if (plan.pictures) row.prepend(toppingIcon(line.topping, 'pz-icon'));
      row.dataset.topping = line.topping;
      return row;
    });
    const head = el(
      'div',
      'pz-head',
      el('span', '', next ? 'Next' : 'Order'),
      el('b', '', `#${index + 1}`)
    );
    const card = el('div', `pz-ticket ${next ? 'next' : 'now'}`, head, el('ul', '', ...lines));
    card.style.setProperty('--tilt', `${(index % 3) - 1}deg`);
    return card;
  };

  /** Hangs the order up now on the rail, with the next one peeking in behind. */
  const showTickets = (arrive: boolean) => {
    const index = state.order;
    const now = makeTicket(orderOf(plan, state), index, false);
    const after = makeTicket(plan.orders[(index + 1) % plan.orders.length], index + 1, true);
    const old = ticket;
    if (old) {
      // The finished ticket gets stamped and whisked off to the left.
      old.classList.add('gone');
      later(() => old.remove(), 500);
    }
    for (const stale of rail.querySelectorAll('.pz-ticket.next')) stale.remove();
    rail.append(after, now);
    if (arrive) {
      replay(now, 'slide');
      replay(after, 'peek');
    }
    ticket = now;
  };

  /** Updates the tallies on the ticket to what's on the pizza now. */
  /** Ticks off the ticket's lines: the order up now by default, or a pizza just served. */
  const tally = (changed?: Topping, served?: PizzaOrder) => {
    if (!ticket) return;
    const order = served ?? orderOf(plan, state);
    for (const row of ticket.querySelectorAll<HTMLElement>('.pz-line')) {
      const topping = row.dataset.topping as Topping;
      const line = order.lines.find(one => one.topping === topping);
      if (!line) continue;
      const placed = served ? line.count : (state.placed[topping] ?? 0);
      const mark = row.querySelector('.pz-tally');
      if (mark) mark.textContent = tallyText(placed, line.count);
      row.classList.toggle('done', placed >= line.count);
      row.classList.toggle('some', placed > 0 && placed < line.count);
      if (topping === changed) replay(row, 'tick');
    }
  };

  // ------------------------------------------------------------ the tray

  /** Fills the bins. With `swap`, only a bin whose topping changed deals in, marked as new. */
  const fillTray = (toppings: Topping[], swap: boolean) => {
    const before = shownTray;
    shownTray = toppings;
    tray.style.setProperty('--cols', String(toppings.length > 6 ? 4 : 3));
    tray.replaceChildren(
      ...toppings.map((topping, index) => {
        const bin = el(
          'button',
          'pz-bin',
          toppingIcon(topping, 'pz-heap', true),
          el('span', 'pz-name', TOPPING_NAMES[topping])
        );
        bin.type = 'button';
        bin.dataset.topping = topping;
        if (swap && before[index] !== topping) {
          bin.classList.add('deal', 'fresh');
          bin.append(el('i', 'pz-new', 'New!'));
        }
        return bin;
      })
    );
    if (swap) {
      sound.whiff();
      sound.tone(700, 0.12, { type: 'triangle', volume: 0.12, slide: 1.6 });
    }
  };

  // ------------------------------------------------------------ the pizza

  const newPie = (arrive: boolean) => {
    const node = svgEl('g', { class: 'pz-pie' });
    const spin = svgEl('g');
    const tops = svgEl('g');
    spin.append(...svgShapes(BASE_ART), tops);
    node.append(spin);
    pies.append(node);
    pie = { node, tops, spots: [] };
    if (arrive) {
      replay(node, 'arrive');
      sound.tone(300, 0.14, { type: 'triangle', volume: 0.2, slide: 1.5 });
      later(() => sound.thud(), ARRIVE_MS - 40);
    }
  };

  /** A free spot on the cheese, as far from the other pieces as a few tries can find. */
  const freeSpot = (spots: [number, number][]): [number, number] => {
    let best: [number, number] = [0, 0];
    let bestGap = -1;
    for (let attempt = 0; attempt < 14; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * SPREAD;
      const spot: [number, number] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
      const gap = Math.min(999, ...spots.map(([x, y]) => Math.hypot(x - spot[0], y - spot[1])));
      if (gap > bestGap) {
        best = spot;
        bestGap = gap;
      }
      if (gap >= PIECE_GAP) break;
    }
    return best;
  };

  /** Where a point on screen is, in the pizza's own units. */
  const toPizza = (x: number, y: number): [number, number] => {
    const matrix = pizza.getScreenCTM();
    if (!matrix) return [0, 0];
    const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return [point.x, point.y];
  };

  /** Flings a portion from its bin onto the pizza: each piece flies over and lands with a plop. */
  const dropPortion = (target: Pie, topping: Topping, from: Element) => {
    const [bx, by] = toPizza(...centerOf(from));
    for (let index = 0; index < PIECES; index += 1) {
      const [x, y] = freeSpot(target.spots);
      target.spots.push([x, y]);
      const at = svgEl('g', { transform: `translate(${f(x)} ${f(y)})` });
      const piece = svgEl('g', { class: 'pz-piece' });
      piece.style.setProperty('--fx', `${f(bx - x)}px`);
      piece.style.setProperty('--fy', `${f(by - y)}px`);
      piece.style.setProperty('--d', `${index * 45}ms`);
      const turn = svgEl('g', {
        transform: `rotate(${Math.round(random() * 360)}) scale(${PIECE_SCALE})`,
      });
      turn.append(...svgShapes(ART[topping]));
      piece.append(turn);
      at.append(piece);
      target.tops.append(at);
    }
  };

  /**
   * The pizza leaves, a moment after its last portion lands: cut and slid off to the customer, or
   * flung in the bin. The next base can come in while it goes.
   */
  const sendOff = (how: 'served' | 'binned', delayMs: number) => {
    const leaving = pie;
    pie = null;
    if (!leaving) return;
    later(() => {
      if (how === 'served') leaving.node.firstElementChild?.append(...svgShapes(CUTS));
      replay(leaving.node, how);
    }, delayMs);
    later(() => leaving.node.remove(), delayMs + LEAVE_MS);
  };

  // ------------------------------------------------------------ scoring

  const binned = () => ({ binned: state.binned });

  const showScore = () => {
    const score = pizzaScore(plan, state);
    if (score === lastScore) return;
    lastScore = score;
    count.textContent = score.toFixed(1);
    replay(count, 'bump');
    ctx.report(score, false, score, binned());
    const passing = score >= ctx.threshold;
    count.classList.toggle('safe', passing);
    need.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const box = need.getBoundingClientRect();
      floatText(box.left + box.width / 2, box.bottom + 30, 'Safe!', 'good');
      sound.chord();
    }
  };

  // ------------------------------------------------------------ tapping

  const onAdded = (topping: Topping, bin: Element) => {
    if (pie) dropPortion(pie, topping, bin);
    tally(topping);
    const share = (state.placed[topping] ?? 0) + Object.keys(state.placed).length;
    sound.plink(share * 2);
    sound.noiseHit(0.05, { filter: 'lowpass', freq: 1800, volume: 0.25 });
    buzz(10);
  };

  /** Ding! A bell, the pizza cut and slid away, and the next ticket up. */
  const onServed = (topping: Topping, bin: Element, order: PizzaOrder) => {
    if (pie) dropPortion(pie, topping, bin);
    tally(topping, order);
    sendOff('served', 200);
    sound.tone(1568, 0.6, { type: 'sine', volume: 0.3 });
    sound.tone(2349, 0.45, { type: 'triangle', volume: 0.12 });
    sound.streak(4);
    buzz([20, 30, 60]);
    const [x, y] = centerOf(pizza);
    shockwave(x, y, '#ffd23f', 360);
    burst(x, y, { count: 26, spread: 200 });
    bigText(CHEERS[(state.served - 1) % CHEERS.length]);
    ctx.event('served', state.served);
    if (ticket) ticket.classList.add('paid');
    later(() => {
      if (done) return;
      showTickets(true);
      const next = orderOf(plan, state).tray;
      if (next.join(',') !== shownTray.join(',')) fillTray(next, true);
    }, 220);
  };

  /** Splat. The pizza is flung in the bin and the ticket's tallies start again. */
  const onWrong = (topping: Topping, bin: Element, tooMany: boolean) => {
    replay(bin, 'wrong');
    const [x, y] = centerOf(bin);
    floatText(x, y - 40, tooMany ? 'Too many!' : 'Not on it!', 'bad');
    if (pie) dropPortion(pie, topping, bin);
    sendOff('binned', 100);
    locked = true;
    lock.hidden = false;
    lock.style.setProperty('--left', '1');
    replay(lock, 'slam');
    flash('#ff4d5e', 0.35);
    shake('small');
    sound.splat();
    sound.bad();
    buzz([70, 40, 70]);
    ctx.event('binned', state.binned);
    tally();
    if (ticket) replay(ticket, 'shake');
  };

  /** A tap while the next base is on its way only rattles. */
  const dud = (bin: Element) => {
    replay(bin, 'dud');
    if (locked) replay(lock, 'jolt');
    sound.tone(120, 0.07, { type: 'square', volume: 0.1 });
    buzz(15);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const bin = (event.target as Element).closest<HTMLElement>('.pz-bin');
    const ms = ctx.now() - ctx.startsAt;
    if (!bin || done || ms < 0 || ctx.now() >= ctx.endsAt) return;
    const topping = bin.dataset.topping as Topping;
    const before = state;
    const result = addTopping(plan, state, topping, ms);
    state = result.state;
    if (result.outcome !== 'locked') replay(bin, 'press');
    switch (result.outcome) {
      case 'locked': {
        dud(bin);
        return;
      }
      case 'added': {
        onAdded(topping, bin);
        break;
      }
      case 'served': {
        onServed(topping, bin, orderOf(plan, before));
        break;
      }
      case 'wrong': {
        const wanted = orderOf(plan, before).lines.some(line => line.topping === topping);
        onWrong(topping, bin, wanted);
        break;
      }
    }
    showScore();
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    wrap.classList.add('live');
    sound.go();
    buzz(20);
  };

  /** Brings on a fresh base just before taps count again, and runs the bin lock's bar down. */
  const baseTick = (ms: number) => {
    if (locked) {
      const left = state.lockedUntil - ms;
      lock.style.setProperty('--left', Math.max(0, left / BIN_MS).toFixed(3));
      if (left <= 0) {
        locked = false;
        lock.hidden = true;
      }
    }
    if (!pie && ms >= state.lockedUntil - ARRIVE_MS) newPie(true);
  };

  const finish = () => {
    done = true;
    const score = pizzaScore(plan, state);
    ctx.report(score, true, score, binned());
    count.textContent = score.toFixed(1);
    locked = false;
    lock.hidden = true;
    wrap.classList.remove('live');
    const good = score >= ctx.threshold;
    verdict.textContent = `${formatScore('pizza', score)}${good ? '!' : ': not enough!'}`;
    verdict.className = `pz-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    wrap.classList.add(good ? 'won' : 'lost');
    const [x, y] = centerOf(pizza);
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
    if (!started || done) return;
    baseTick(ms);
    if (time >= ctx.endsAt) finish();
  });

  fillTray(orderOf(plan, state).tray, false);
  showTickets(false);
  newPie(false);
  tray.addEventListener('pointerdown', onTap);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      tray.removeEventListener('pointerdown', onTap);
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
