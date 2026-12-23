/** Pizza Maker's tutorial: make one order, double and all, then bin the next pizza and start it again. */
import type { PizzaPlan, Topping } from '../../../src/game/gauntlet/pizza';
import { runPizza } from '../games/pizza';
import { around, onElement } from './anchors';
import { tap } from './gestures';
import type { Anchor, Keyframe, Spot, TutorialScript } from './script';

const TRAY: Topping[] = ['basil', 'pepperoni', 'ham', 'mushroom', 'pineapple', 'olive'];
const PLAN: PizzaPlan = {
  orders: [
    {
      lines: [
        { topping: 'basil', count: 1 },
        { topping: 'pepperoni', count: 2 },
      ],
      tray: TRAY,
    },
    {
      lines: [
        { topping: 'mushroom', count: 1 },
        { topping: 'olive', count: 2 },
      ],
      tray: TRAY,
    },
    {
      lines: [
        { topping: 'ham', count: 1 },
        { topping: 'basil', count: 1 },
      ],
      tray: TRAY,
    },
  ],
  pictures: true,
};

const bin = (topping: Topping) => onElement(`.pz-bin[data-topping="${topping}"]`, 0);

/** Where the order up now hangs. It stays put as tickets slide in and out. The words go above. */
const ticketRoom: Anchor = stage => {
  const rail = onElement('.pz-rail', 0)(stage);
  return rail && { ...rail, x: rail.x + rail.width * 0.01, width: rail.width * 0.69 };
};
const ticket: Spot = { on: ticketRoom, from: 0, tone: 'do', shape: 'box' };
/** The pizza, and its toppings below. */
const kitchen: Spot = {
  on: around(onElement('.pz-board', 0), onElement('.pz-tray', 0)),
  from: 0,
  tone: 'do',
  shape: 'box',
};

/** Nothing here needs slowing down, so the game's clock runs at its usual speed. */
const running = (gameMs: number, ms: number): Keyframe[] => [
  [0, gameMs],
  [ms, gameMs + ms],
];

export function pizzaTutorial(): TutorialScript {
  return {
    run: ctx => runPizza(ctx, PLAN),
    steps: {
      read: {
        clock: running(0, 3700),
        spots: [ticket, { ...kitchen, from: 1300 }],
        hand: [tap(bin('basil'), 2500, { from: 1600, until: 3400 })],
      },
      double: {
        clock: running(3700, 4000),
        spots: [ticket, kitchen],
        hand: [tap(bin('pepperoni'), 1500, { from: 700 }), tap(bin('pepperoni'), 2100)],
      },
      // Wrong on purpose. The remake stops part way, as another pizza would pass the first bar and
      // say so.
      wrong: {
        clock: running(7700, 4200),
        spots: [
          ticket,
          kitchen,
          { on: bin('pineapple'), from: 300, until: 2300, tone: 'dont', shape: 'box' },
        ],
        hand: [tap(bin('pineapple'), 1500, { from: 700 }), tap(bin('mushroom'), 3100)],
      },
    },
  };
}
