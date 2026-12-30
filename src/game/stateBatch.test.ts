import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyClient } from './party';
import { SlapdashGame } from './slapdash/game';
import { STATE_GAP_MS, StateBatch } from './stateBatch';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setUp(gap = STATE_GAP_MS) {
  const send = vi.fn();
  return { send, batch: new StateBatch(send, () => gap) };
}

describe('StateBatch', () => {
  it('sends the first change at once, and the ones just after it together', () => {
    const { send, batch } = setUp();
    expect(batch.update('lobby')).toBe(true);
    for (let i = 0; i < 20; i += 1) expect(batch.update('lobby')).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(STATE_GAP_MS);
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never holds up the game moving on, or sends that twice', () => {
    const { send, batch } = setUp();
    batch.update('vote');
    batch.update('vote');
    expect(batch.update('reveal')).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('keeps the gap between states that waited', () => {
    const { send, batch } = setUp();
    batch.update('play');
    batch.update('play');
    vi.advanceTimersByTime(STATE_GAP_MS);
    expect(batch.update('play')).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends nothing once stopped, and everything with no gap', () => {
    const { send, batch } = setUp();
    batch.update('play');
    batch.update('play');
    batch.stop();
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);

    const eager = setUp(0);
    expect(eager.batch.update('play')).toBe(true);
    expect(eager.batch.update('play')).toBe(true);
  });
});

describe('a room full of phones', () => {
  it('hears about everyone holding in a few states, and each joiner hears back at once', () => {
    const game = new SlapdashGame();
    const states: number[] = [];
    const phones = Array.from({ length: 24 }, (_, i) => {
      const client: PartyClient = {
        role: 'player',
        send: data => void ((data as { t: string }).t === 'state' && (states[i] = states[i] + 1)),
      };
      states[i] = 0;
      game.connect(client);
      game.handle(client, { t: 'join', name: `P${i}`, look: i });
      expect(states[i]).toBeGreaterThan(0);
      return client;
    });
    vi.advanceTimersByTime(1000);
    game.handle(phones[0], { t: 'start' });
    game.handle(phones[0], { t: 'skip' });
    vi.advanceTimersByTime(1000);
    states.fill(0);
    for (const phone of phones) game.handle(phone, { t: 'hold', on: true });
    vi.advanceTimersByTime(STATE_GAP_MS);
    expect(states).toEqual(phones.map(() => 2));
    game.stop();
  });
});
