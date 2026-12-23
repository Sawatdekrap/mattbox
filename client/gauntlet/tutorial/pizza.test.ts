import { expect, it, vi } from 'vitest';
import { threshold } from '../../../src/game/gauntlet/minigames';
import { addTopping, pizzaScore, startPizza } from '../../../src/game/gauntlet/pizza';
import type { PizzaPlan, Topping } from '../../../src/game/gauntlet/pizza';
import type { GameContext } from '../games/context';
import { pizzaTutorial } from './pizza';
import { clockAt } from './script';

const { runPizza } = vi.hoisted(() => ({ runPizza: vi.fn() }));
vi.mock('../games/pizza', () => ({ runPizza }));
// Leaves each place as its selector, to check which bins the hand taps.
vi.mock('./anchors', () => ({ around: vi.fn(), onElement: (selector: string) => selector }));

it("serves one pizza, then bins one and starts it again, in Pizza Maker's tutorial", () => {
  const { run, steps } = pizzaTutorial();
  run({} as GameContext);
  const plan = runPizza.mock.lastCall![1] as PizzaPlan;
  let state = startPizza();
  const play = (id: string) =>
    steps[id].hand.map(({ path, down }) => {
      const topping = /topping="(\w+)"/.exec(path[0] as unknown as string)![1] as Topping;
      const result = addTopping(plan, state, topping, clockAt(steps[id].clock, down));
      state = result.state;
      return result.outcome;
    });

  expect(play('read')).toEqual(['added']);
  expect(play('double')).toEqual(['added', 'served']);
  expect(play('wrong')).toEqual(['wrong', 'added']);
  // Any higher and "Safe!" would pop up.
  expect(pizzaScore(plan, state)).toBeLessThan(threshold('pizza', 0));
});
