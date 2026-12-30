import { describe, expect, it } from 'vitest';
import { GameClock } from './clock';

/** A page whose clock is `ahead` ms ahead of the game's. */
function setUp(ahead = 5000) {
  const time = { game: 1_000_000, ahead };
  const clock = new GameClock(() => time.game + time.ahead);
  const receive = (delay: number) => {
    const sentAt = time.game;
    time.game += delay;
    clock.sync(sentAt);
  };
  const error = () => clock.now() - time.game;
  return { time, clock, receive, error };
}

describe('GameClock', () => {
  it('is only out by how long the message took', () => {
    const { receive, error } = setUp();
    receive(20);
    expect(error()).toBe(-20);
  });

  it('is not thrown off by a message that was held up', () => {
    const { receive, error } = setUp();
    receive(20);
    receive(800);
    expect(error()).toBe(-20);
  });

  it('gets better with a quicker message', () => {
    const { receive, error } = setUp();
    receive(800);
    receive(10);
    expect(error()).toBe(-10);
  });

  it('follows a clock that is set anew, once older messages stop counting', () => {
    const { time, receive, error } = setUp();
    receive(20);
    time.ahead += 3000;
    time.game += 61_000;
    receive(20);
    expect(error()).toBe(-20);
  });

  it('starts again after a reset', () => {
    const { time, clock, receive, error } = setUp();
    receive(20);
    time.ahead += 3000;
    clock.reset();
    receive(50);
    expect(error()).toBe(-50);
  });

  it('ignores a time that is not one', () => {
    const { clock, receive, error } = setUp();
    receive(20);
    clock.sync(0);
    clock.sync(NaN);
    expect(error()).toBe(-20);
  });
});
