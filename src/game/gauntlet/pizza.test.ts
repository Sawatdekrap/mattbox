import { describe, expect, it } from 'vitest';
import {
  durationMs,
  formatScore,
  formatThreshold,
  HARD_FROM_LEVEL,
  isHard,
  PIZZA_MS,
  seededRandom,
  threshold,
} from './minigames';
import {
  addTopping,
  BIN_MS,
  canTap,
  EASY_BINS,
  HARD_BINS,
  lineLabel,
  MOST_PORTIONS,
  orderOf,
  orderStyle,
  pizzaPlan,
  pizzaScore,
  placedCount,
  portionsOf,
  SERVE_MS,
  startPizza,
  TOPPING_NAMES,
  TOPPINGS,
} from './pizza';
import type { OrderStyle, PizzaOrder, PizzaPlan, PizzaState } from './pizza';

const SEEDS = Array.from({ length: 60 }, (_, index) => index * 7919 + 5);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 1, HARD_FROM_LEVEL + 4, 40];

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const ordersAt = (level: number) =>
  SEEDS.flatMap(seed => pizzaPlan(seed, level).orders.slice(0, 12));
const sizeAt = (level: number) => average(ordersAt(level).map(order => portionsOf(order.lines)));
const toppingsAt = (level: number) => average(ordersAt(level).map(order => order.lines.length));
const shareWith = (level: number, count: number) =>
  average(ordersAt(level).map(order => (order.lines.some(line => line.count === count) ? 1 : 0)));

/** A plan with these orders, all on one tray, for hand-made cases. */
const planOf = (...orders: PizzaOrder['lines'][]): PizzaPlan => ({
  orders: orders.map(lines => ({
    lines,
    tray: ['pepperoni', 'mushroom', 'olive', 'ham', 'basil', 'onion'],
  })),
  pictures: true,
});

/** Taps every portion of the order up now, one after another, `gapMs` apart from `ms`. */
function makeOrder(plan: PizzaPlan, state: PizzaState, ms: number, gapMs = 100) {
  let at = ms;
  let result = { state, outcome: 'locked' as ReturnType<typeof addTopping>['outcome'] };
  for (const line of orderOf(plan, state).lines) {
    for (let portion = 0; portion < line.count; portion += 1) {
      result = addTopping(plan, result.state, line.topping, at);
      at += gapMs;
    }
  }
  return { ...result, at };
}

interface Player {
  /** How long a new order takes to read, by its toppings. It overlaps the serve beat. */
  readMs: (toppings: number, hard: boolean) => number;
  /** How long finding a topping's bin and tapping it takes, and tapping the same one again. */
  tapMs: (hard: boolean) => number;
  againMs: number;
  /** The chance each pizza gets a wrong topping partway through. */
  slip: number;
}

/** A quick player: reads fast, knows the tray, and bins one pizza in twenty. */
const QUICK: Player = {
  readMs: (toppings, hard) => (hard ? 500 + 350 * toppings : 300 + 200 * toppings),
  tapMs: hard => (hard ? 420 : 300),
  againMs: 170,
  slip: 0.05,
};
/** A sloppy player: slower at everything, and bins one pizza in three. */
const SLOPPY: Player = {
  readMs: (toppings, hard) => (hard ? 900 + 550 * toppings : 600 + 350 * toppings),
  tapMs: hard => (hard ? 600 : 450),
  againMs: 250,
  slip: 0.3,
};

/** The taps an order takes, a portion at a time, each marked when it repeats the one before. */
const tapsFor = (order: PizzaOrder) =>
  order.lines.flatMap(line =>
    Array.from({ length: line.count }, (_, portion) => ({
      topping: line.topping,
      again: portion > 0,
    }))
  );

/**
 * One go at the order up now, starting at `from`: every tap in turn, unless the player slips at tap
 * `slipAt` and hits a topping that isn't on it. Stops early if the bell goes.
 */
function attempt(
  plan: PizzaPlan,
  start: PizzaState,
  player: Player,
  hard: boolean,
  from: number,
  slipAt: number
): { state: PizzaState; ms: number; over: boolean } {
  const order = orderOf(plan, start);
  const stray = order.tray.find(topping => !order.lines.some(line => line.topping === topping))!;
  let state = start;
  let ms = from;
  for (const [index, tap] of tapsFor(order).entries()) {
    ms += tap.again ? player.againMs : player.tapMs(hard);
    if (ms > PIZZA_MS) return { state, ms, over: true };
    const slipped = index === slipAt;
    state = addTopping(plan, state, slipped ? stray : tap.topping, ms).state;
    if (slipped) break;
  }
  return { state, ms, over: false };
}

/** Plays a whole round as this player would, and returns the score at the bell. */
function playRound(plan: PizzaPlan, level: number, player: Player, seed: number): number {
  const random = seededRandom(seed);
  const hard = isHard(level);
  let state = startPizza();
  let readyAt = player.readMs(orderOf(plan, state).lines.length, hard);
  for (;;) {
    const order = orderOf(plan, state);
    const slipAt = random() < player.slip ? Math.floor(random() * portionsOf(order.lines)) : -1;
    const go = attempt(plan, state, player, hard, Math.max(state.lockedUntil, readyAt), slipAt);
    state = go.state;
    if (go.over) return pizzaScore(plan, state);
    // After a bin the order is the same, so a glance at it is enough. After a serve, the next
    // order can be read while its base comes in.
    readyAt =
      slipAt >= 0
        ? state.lockedUntil + 300
        : go.ms + player.readMs(orderOf(plan, state).lines.length, hard);
  }
}

const scoresAt = (level: number, player: Player) =>
  SEEDS.map((seed, index) => playRound(pizzaPlan(seed, level), level, player, index + 1));

/** Checks an order is fair: only toppings from its tray, none twice, and no more than the style allows. */
function expectFair(order: PizzaOrder, style: OrderStyle, bins: number) {
  expect(order.tray).toHaveLength(bins);
  expect(new Set(order.tray).size).toBe(bins);
  for (const topping of order.tray) expect(TOPPINGS).toContain(topping);
  const toppings = order.lines.map(line => line.topping);
  expect(new Set(toppings).size).toBe(toppings.length);
  for (const line of order.lines) {
    expect(order.tray).toContain(line.topping);
    expect(line.count).toBeGreaterThanOrEqual(1);
    expect(line.count).toBeLessThanOrEqual(3);
  }
  expect(order.lines.length).toBeGreaterThanOrEqual(style.fewest);
  expect(order.lines.length).toBeLessThanOrEqual(style.most);
  expect(portionsOf(order.lines)).toBeLessThanOrEqual(style.portions);
  // There's always a wrong bin to avoid, and a right one for every line.
  expect(order.lines.length).toBeLessThan(bins);
}

describe('pizza maker', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(pizzaPlan(42, 3)).toEqual(pizzaPlan(42, 3));
    expect(pizzaPlan(42, HARD_FROM_LEVEL + 2)).toEqual(pizzaPlan(42, HARD_FROM_LEVEL + 2));
    expect(pizzaPlan(42, 3)).not.toEqual(pizzaPlan(43, 3));
    expect(durationMs('pizza', 3, 42)).toBe(PIZZA_MS);
  });

  it('has more orders than anyone could make in a round', () => {
    for (const level of LEVELS) {
      // One tap an order, with nothing between taps but the serve beat.
      expect(pizzaPlan(1, level).orders.length).toBeGreaterThan(PIZZA_MS / SERVE_MS);
    }
  });

  it('starts with one or two toppings, one portion each, on a tray of 6 that stays put', () => {
    for (const seed of SEEDS) {
      const plan = pizzaPlan(seed, 0);
      expect(plan.pictures).toBe(true);
      const [first] = plan.orders;
      expect(first.tray).toHaveLength(EASY_BINS);
      for (const order of plan.orders) {
        expect(order.tray).toEqual(first.tray);
        expect(order.lines.length).toBeGreaterThanOrEqual(1);
        expect(order.lines.length).toBeLessThanOrEqual(2);
        for (const line of order.lines) expect(line.count).toBe(1);
      }
    }
    // Both sizes turn up.
    expect(toppingsAt(0)).toBeGreaterThan(1.3);
    expect(toppingsAt(0)).toBeLessThan(1.7);
  });

  it('grows orders a level at a time: more toppings, then doubles, then triples', () => {
    for (let level = 0; level < 16; level += 1) {
      // Orders vary, so the averages wobble a little between levels.
      expect(sizeAt(level + 1)).toBeGreaterThan(sizeAt(level) - 0.1);
      expect(toppingsAt(level + 1)).toBeGreaterThan(toppingsAt(level) - 0.1);
    }
    for (let level = 0; level < 12; level += 2) {
      expect(sizeAt(level + 2)).toBeGreaterThan(sizeAt(level));
    }
    // No doubles until level 2, and no triples until a level into hard.
    expect(shareWith(0, 2) + shareWith(1, 2)).toBe(0);
    expect(shareWith(2, 2)).toBeGreaterThan(0.1);
    expect(shareWith(HARD_FROM_LEVEL, 3)).toBe(0);
    expect(shareWith(HARD_FROM_LEVEL + 1, 3)).toBeGreaterThan(0);
    expect(shareWith(HARD_FROM_LEVEL + 6, 3)).toBeGreaterThan(shareWith(HARD_FROM_LEVEL + 1, 3));
    expect(sizeAt(HARD_FROM_LEVEL)).toBeGreaterThan(sizeAt(0) + 1.2);
    expect(sizeAt(40)).toBeGreaterThan(6);
    expect(Math.max(...ordersAt(40).map(order => portionsOf(order.lines)))).toBe(MOST_PORTIONS);
  });

  it('eases every part of an order in on its own', () => {
    expect(orderStyle(0)).toEqual({ fewest: 1, most: 2, doubles: 0, triples: 0, portions: 2 });
    for (let level = 0; level < 30; level += 1) {
      const now = orderStyle(level);
      const next = orderStyle(level + 1);
      for (const key of Object.keys(now) as (keyof typeof now)[]) {
        expect(next[key]).toBeGreaterThanOrEqual(now[key]);
      }
      expect(now.fewest).toBeLessThanOrEqual(now.most);
      expect(now.most).toBeLessThanOrEqual(now.portions);
      expect(now.doubles + now.triples).toBeLessThan(1);
    }
    expect(orderStyle(40).portions).toBe(MOST_PORTIONS);
  });

  // Sweeps every level, so slow CI agents need more than the default 5 s.
  it('only ever orders what is in the tray, fairly, and never the same order twice running', () => {
    for (const level of LEVELS) {
      const style = orderStyle(level);
      const bins = isHard(level) ? HARD_BINS : EASY_BINS;
      for (const seed of SEEDS.slice(0, 20)) {
        const plan = pizzaPlan(seed, level);
        expect(plan.pictures).toBe(!isHard(level));
        for (const order of plan.orders) expectFair(order, style, bins);
        for (const [index, order] of plan.orders.slice(1).entries()) {
          expect(order.lines).not.toEqual(plan.orders[index].lines);
        }
      }
    }
  }, 20_000);

  it('swaps one bin for a new topping every hard order, and often puts it on the order', () => {
    let onOrder = 0;
    let swaps = 0;
    for (const seed of SEEDS.slice(0, 20)) {
      const { orders } = pizzaPlan(seed, HARD_FROM_LEVEL);
      expect(orders[0].fresh).toBeUndefined();
      for (const [index, order] of orders.entries()) {
        if (index === 0) continue;
        const before = orders[index - 1];
        const changed = order.tray
          .map((topping, spot) => [topping, before.tray[spot]] as const)
          .filter(([now, then]) => now !== then);
        // One bin, the rest where they were, and something that wasn't in the tray at all.
        expect(changed).toHaveLength(1);
        const [[fresh, out]] = changed;
        expect(order.fresh).toBe(fresh);
        expect(order.out).toBe(out);
        expect(before.tray).not.toContain(fresh);
        // Never straight back to the topping that just went out.
        expect(fresh).not.toBe(before.out);
        swaps += 1;
        if (order.lines.some(line => line.topping === fresh)) onOrder += 1;
      }
    }
    expect(onOrder / swaps).toBeGreaterThan(0.4);
    // Easy trays never change.
    expect(pizzaPlan(1, HARD_FROM_LEVEL - 1).orders.every(order => !order.fresh)).toBe(true);
  });

  it('names every topping, and reads doubles and triples off the ticket', () => {
    for (const topping of TOPPINGS) expect(TOPPING_NAMES[topping].length).toBeGreaterThan(2);
    expect(lineLabel({ topping: 'olive', count: 1 })).toBe('Olive');
    expect(lineLabel({ topping: 'pepperoni', count: 2 })).toBe('2× Pepperoni');
    expect(lineLabel({ topping: 'pepper', count: 3 })).toBe('3× Green pepper');
  });

  it('adds portions, serves a finished pizza and locks taps for the serve beat', () => {
    const plan = planOf(
      [
        { topping: 'pepperoni', count: 2 },
        { topping: 'olive', count: 1 },
      ],
      [{ topping: 'ham', count: 1 }]
    );
    let state = startPizza();
    expect(canTap(state, 0)).toBe(true);
    let result = addTopping(plan, state, 'pepperoni', 100);
    expect(result.outcome).toBe('added');
    expect(result.state.placed).toEqual({ pepperoni: 1 });
    expect(pizzaScore(plan, result.state)).toBeCloseTo(0.3, 5);
    result = addTopping(plan, result.state, 'olive', 200);
    expect(result.outcome).toBe('added');
    expect(placedCount(result.state)).toBe(2);
    expect(pizzaScore(plan, result.state)).toBeCloseTo(0.6, 5);
    result = addTopping(plan, result.state, 'pepperoni', 300);
    expect(result.outcome).toBe('served');
    state = result.state;
    expect(state).toEqual({
      order: 1,
      placed: {},
      served: 1,
      binned: 0,
      lockedUntil: 300 + SERVE_MS,
    });
    expect(pizzaScore(plan, state)).toBe(1);
    expect(orderOf(plan, state)).toBe(plan.orders[1]);
    // Nothing counts until the next base is in.
    expect(canTap(state, 300 + SERVE_MS - 1)).toBe(false);
    result = addTopping(plan, state, 'olive', 300 + SERVE_MS - 1);
    expect(result).toEqual({ state, outcome: 'locked' });
    result = addTopping(plan, state, 'ham', 300 + SERVE_MS);
    expect(result.outcome).toBe('served');
    expect(result.state.served).toBe(2);
    // Past the last order, they come round again.
    expect(orderOf(plan, result.state)).toBe(plan.orders[0]);
  });

  it('bins the pizza for a topping not on the order, or one portion too many', () => {
    const plan = planOf([
      { topping: 'pepperoni', count: 2 },
      { topping: 'olive', count: 1 },
    ]);
    let result = addTopping(plan, startPizza(), 'pepperoni', 100);
    result = addTopping(plan, result.state, 'mushroom', 200);
    expect(result.outcome).toBe('wrong');
    expect(result.state).toEqual({
      order: 0,
      placed: {},
      served: 0,
      binned: 1,
      lockedUntil: 200 + BIN_MS,
    });
    expect(pizzaScore(plan, result.state)).toBe(0);
    expect(addTopping(plan, result.state, 'olive', 200 + BIN_MS - 1).outcome).toBe('locked');
    result = addTopping(plan, result.state, 'olive', 200 + BIN_MS);
    expect(result.outcome).toBe('added');
    result = addTopping(plan, result.state, 'olive', 1000);
    expect(result.outcome).toBe('wrong');
    expect(result.state.binned).toBe(2);
    // The same order comes back, from scratch.
    const again = makeOrder(plan, result.state, 1000 + BIN_MS);
    expect(again.outcome).toBe('served');
    expect(again.state).toMatchObject({ served: 1, binned: 2 });
  });

  it('rounds the score down to a tenth, and caps it at the best', () => {
    const plan = planOf([
      { topping: 'pepperoni', count: 3 },
      { topping: 'basil', count: 3 },
      { topping: 'onion', count: 1 },
    ]);
    let state: PizzaState = { ...startPizza(), served: 2 };
    for (let portion = 0; portion < 6; portion += 1) {
      state = addTopping(plan, state, portion < 3 ? 'pepperoni' : 'basil', portion * 100).state;
    }
    // Six of seven portions: 2.857, shown as 2.8.
    expect(pizzaScore(plan, state)).toBeCloseTo(2.8, 5);
    expect(pizzaScore(plan, { ...state, served: 45 })).toBe(30);
    expect(formatScore('pizza', 2.5)).toBe('2.5 pizzas');
    expect(formatThreshold('pizza', threshold('pizza', 0))).toBe('1.5+ pizzas');
  });

  it('sets a bar a quick player clears at every level, and a sloppy one misses later on', () => {
    const levels = Array.from({ length: 16 }, (_, level) => level);
    for (const level of levels) {
      // A quick player beats the bar by a quarter or more on average, even at the biggest orders.
      expect(average(scoresAt(level, QUICK))).toBeGreaterThan(threshold('pizza', level) * 1.25);
    }
    // Until it turns hard, even a quick player's unluckiest round clears it.
    for (const level of levels.filter(one => one < HARD_FROM_LEVEL)) {
      expect(Math.min(...scoresAt(level, QUICK))).toBeGreaterThanOrEqual(threshold('pizza', level));
    }
    // A sloppy player gets by at first, but not once orders are big and the tray keeps changing.
    for (const level of [0, 1, 2]) {
      expect(average(scoresAt(level, SLOPPY))).toBeGreaterThan(threshold('pizza', level));
    }
    for (const level of levels.filter(one => one >= HARD_FROM_LEVEL + 2)) {
      expect(average(scoresAt(level, SLOPPY))).toBeLessThan(threshold('pizza', level));
    }
    expect(threshold('pizza', 0)).toBeCloseTo(1.5, 5);
    expect(threshold('pizza', 40)).toBeCloseTo(2.5, 5);
  });
});
