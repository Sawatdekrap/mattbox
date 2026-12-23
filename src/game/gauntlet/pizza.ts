/**
 * Pizza Maker: orders come in on tickets, and each tap on a topping bin puts a portion of that
 * topping on the pizza. A pizza that matches its order exactly is served, and the next order comes
 * up. A topping the order doesn't have, or one portion too many, gets the pizza binned, and a fresh
 * base comes for the same order. Like minigames.ts, this must stay free of Node and DOM APIs: the
 * server and the big screen may import it too.
 */
import { HARD_FROM_LEVEL, isHard, MINIGAMES, seededRandom } from './minigames';

/** Every topping there is. A round's tray holds some of them. */
export const TOPPINGS = [
  'pepperoni',
  'mushroom',
  'olive',
  'pepper',
  'pineapple',
  'basil',
  'onion',
  'ham',
  'tomato',
  'anchovy',
] as const;
export type Topping = (typeof TOPPINGS)[number];

/** What tickets call each topping. */
export const TOPPING_NAMES: Record<Topping, string> = {
  pepperoni: 'Pepperoni',
  mushroom: 'Mushroom',
  olive: 'Olive',
  pepper: 'Green pepper',
  pineapple: 'Pineapple',
  basil: 'Basil',
  onion: 'Onion',
  ham: 'Ham',
  tomato: 'Tomato',
  anchovy: 'Anchovy',
};

/** Bins in the tray: 6 at first, 8 once hard. */
export const EASY_BINS = 6;
export const HARD_BINS = 8;
/** After a pizza is served, the next base arrives this long later. No taps until then. */
export const SERVE_MS = 600;
/** After a pizza is binned, a fresh base arrives this long later. No taps until then. */
export const BIN_MS = 650;
/** No order ever takes more taps than this. */
export const MOST_PORTIONS = 8;
/** More orders than anyone could make in a round, even tapping as fast as a finger can. */
const ORDERS = 40;

export interface PizzaLine {
  topping: Topping;
  /** Portions of it: 1, or 2 or 3 for a double or triple. */
  count: number;
}

export interface PizzaOrder {
  /** What goes on the pizza, one line per topping, none twice. */
  lines: PizzaLine[];
  /** The tray's bins while this order is up, left to right and top to bottom. */
  tray: Topping[];
  /** Hard only: the topping just swapped into the tray for this order, and the one it replaced. */
  fresh?: Topping;
  out?: Topping;
}

export interface PizzaPlan {
  orders: PizzaOrder[];
  /** Tickets show a picture of each topping. Hard tickets show only words, so they must be read. */
  pictures: boolean;
}

/** How big a level's orders are. Each part ramps with the level on its own, not all at once. */
export interface OrderStyle {
  /** The fewest and most toppings on one order. */
  fewest: number;
  most: number;
  /** The chance each topping on an order is a double, and a triple. */
  doubles: number;
  triples: number;
  /** The most taps one order takes, all portions counted. */
  portions: number;
}

/**
 * Level 0 orders have one or two toppings, one portion each. Each level adds toppings, doubles come
 * in from level 2 and triples one level into hard, and the taps an order can take rise to
 * MOST_PORTIONS.
 */
export function orderStyle(level: number): OrderStyle {
  return {
    fewest: Math.min(3, 1 + Math.floor(level / 4)),
    most: Math.min(5, 2 + Math.floor(level / 3)),
    doubles: level < 2 ? 0 : Math.min(0.4, 0.15 + 0.04 * (level - 2)),
    triples:
      level <= HARD_FROM_LEVEL ? 0 : Math.min(0.2, 0.06 + 0.02 * (level - HARD_FROM_LEVEL - 1)),
    portions: Math.min(MOST_PORTIONS, 2 + Math.floor(level / 2)),
  };
}

const between = (random: () => number, lo: number, hi: number) =>
  lo + Math.floor(random() * (hi - lo + 1));

/** A shuffled copy (Fisher-Yates). */
function shuffled<T>(random: () => number, items: readonly T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

const sameLines = (a: readonly PizzaLine[], b: readonly PizzaLine[]) =>
  a.length === b.length &&
  a.every(line => b.some(other => other.topping === line.topping && other.count === line.count));

/**
 * One order's lines, from the toppings in the tray, trimmed to the style's most taps. A `fresh`
 * topping, just swapped into the tray, makes it onto the order half the time.
 */
function orderLines(
  random: () => number,
  tray: readonly Topping[],
  style: OrderStyle,
  fresh?: Topping
): PizzaLine[] {
  let order = shuffled(random, tray);
  if (fresh && random() < 0.5) order = [fresh, ...order.filter(topping => topping !== fresh)];
  const toppings = order.slice(0, between(random, style.fewest, style.most));
  const lines = toppings.map(topping => {
    const roll = random();
    let count = 1;
    if (roll < style.triples) count = 3;
    else if (roll < style.triples + style.doubles) count = 2;
    return { topping, count };
  });
  // Never more toppings than taps (see orderStyle), so the biggest is always a double or more.
  while (portionsOf(lines) > style.portions) {
    const biggest = lines.reduce((most, line) => (line.count > most.count ? line : most), lines[0]);
    biggest.count -= 1;
  }
  return lines;
}

/**
 * The round's orders. The tray holds 6 of the toppings, and stays put all round, so hands learn
 * where things are. Orders grow with the level (see orderStyle), and no order is the same as the
 * one before. From HARD_FROM_LEVEL the tray holds 8, and for every order one bin swaps its topping
 * for one that wasn't in the tray, so hands that go where a topping used to be get it wrong.
 */
export function pizzaPlan(seed: number, level: number): PizzaPlan {
  const random = seededRandom(seed);
  const hard = isHard(level);
  const style = orderStyle(level);
  const stock = shuffled(random, TOPPINGS).slice(0, hard ? HARD_BINS : EASY_BINS);
  const orders: PizzaOrder[] = [];
  for (let index = 0; index < ORDERS; index += 1) {
    const last = orders.at(-1);
    let tray = last?.tray ?? stock;
    let fresh: Topping | undefined;
    if (hard && last) {
      // Not the one that just went out, so it really is a change.
      const spares = TOPPINGS.filter(topping => !tray.includes(topping) && topping !== last.out);
      const swapIn = spares[Math.floor(random() * spares.length)];
      const spot = Math.floor(random() * tray.length);
      tray = tray.map((topping, place) => (place === spot ? swapIn : topping));
      fresh = swapIn;
    }
    let lines = orderLines(random, tray, style, fresh);
    for (let attempt = 0; attempt < 10 && last && sameLines(lines, last.lines); attempt += 1) {
      lines = orderLines(random, tray, style, fresh);
    }
    const out = last?.tray.find(topping => !tray.includes(topping));
    orders.push({ lines, tray, ...(fresh ? { fresh } : {}), ...(out ? { out } : {}) });
  }
  return { orders, pictures: !hard };
}

/** Taps an order takes: all its portions. */
export function portionsOf(lines: readonly PizzaLine[]): number {
  return lines.reduce((sum, line) => sum + line.count, 0);
}

/** A ticket line as words: "Olive", or "2× Pepperoni" for a double. */
export function lineLabel(line: PizzaLine): string {
  const name = TOPPING_NAMES[line.topping];
  return line.count > 1 ? `${line.count}× ${name}` : name;
}

// ---------------------------------------------------------------- playing it out

export interface PizzaState {
  /** The order up now, by its place in the plan. */
  order: number;
  /** Portions of each topping on the pizza now. */
  placed: Partial<Record<Topping, number>>;
  served: number;
  binned: number;
  /** No taps until then, from the start of the round: the serve beat, or the bin lock. */
  lockedUntil: number;
}

/**
 * What a tap did: put a portion on, finished the pizza, ruined it, or nothing at all because the
 * next base isn't in yet.
 */
export type PizzaOutcome = 'added' | 'served' | 'wrong' | 'locked';

export function startPizza(): PizzaState {
  return { order: 0, placed: {}, served: 0, binned: 0, lockedUntil: 0 };
}

/** The order up now. */
export function orderOf(plan: PizzaPlan, state: PizzaState): PizzaOrder {
  return plan.orders[state.order % plan.orders.length];
}

/** True when a tap at `ms` from the start counts: the base is in, and not being binned. */
export function canTap(state: PizzaState, ms: number): boolean {
  return ms >= state.lockedUntil;
}

/** Portions on the pizza now, all toppings counted. */
export function placedCount(state: PizzaState): number {
  return Object.values(state.placed).reduce((sum, count) => sum + count, 0);
}

/**
 * A tap on a topping's bin at `ms` from the start of the round. A portion the order still needs
 * goes on, and may finish the pizza, which serves it and brings up the next order. Anything else
 * bins the pizza: the order stays, and a fresh base comes once the lock is over.
 */
export function addTopping(
  plan: PizzaPlan,
  state: PizzaState,
  topping: Topping,
  ms: number
): { state: PizzaState; outcome: PizzaOutcome } {
  if (!canTap(state, ms)) return { state, outcome: 'locked' };
  const { lines } = orderOf(plan, state);
  const wanted = lines.find(line => line.topping === topping)?.count ?? 0;
  const count = (state.placed[topping] ?? 0) + 1;
  if (count > wanted) {
    return {
      state: { ...state, placed: {}, binned: state.binned + 1, lockedUntil: ms + BIN_MS },
      outcome: 'wrong',
    };
  }
  const placed = { ...state.placed, [topping]: count };
  const done = lines.every(line => placed[line.topping] === line.count);
  if (!done) return { state: { ...state, placed }, outcome: 'added' };
  return {
    state: {
      ...state,
      order: state.order + 1,
      placed: {},
      served: state.served + 1,
      lockedUntil: ms + SERVE_MS,
    },
    outcome: 'served',
  };
}

/**
 * The score: pizzas served, plus the share of this one's portions on it, rounded down to a tenth
 * so a pizza nearly done never shows as served.
 */
export function pizzaScore(plan: PizzaPlan, state: PizzaState): number {
  const total = portionsOf(orderOf(plan, state).lines);
  const share = placedCount(state) / total;
  const score = Math.floor((state.served + share) * 10 + 1e-9) / 10;
  return Math.min(MINIGAMES.pizza.best, score);
}
