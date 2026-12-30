import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAWER_GRACE_MS, drawerPoints, guessPoints, hintCount, SquiggleGame } from './game';
import type { Settings } from './game';
import { BLANK, PICK_MS } from './shared';
import type { PartyClient } from '../party';
import type { PartyRole } from '../protocol';

/** Drives time by hand: the clock moves and scheduled steps run only when the test says so. */
class TestGame extends SquiggleGame {
  protected override readonly stateGapMs = 0;
  clock = 1_000_000;
  private pending?: { at: number; fn: () => void };

  /** Moves the clock on to the next scheduled step and runs it. */
  step(): void {
    const next = this.pending;
    this.pending = undefined;
    if (!next) return;
    this.clock = Math.max(this.clock, next.at);
    next.fn();
  }

  /** How long until the next scheduled step. */
  get wait(): number | undefined {
    return this.pending && this.pending.at - this.clock;
  }

  protected override schedule(ms: number, fn: () => void): void {
    this.pending = { at: this.clock + Math.max(0, ms), fn };
  }

  protected override cancelScheduled(): void {
    this.pending = undefined;
  }

  protected override now(): number {
    return this.clock;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests reach into messages freely
type Sent = Record<string, any>;

interface FakeClient extends PartyClient {
  sent: Sent[];
  last(type: string): Sent | undefined;
}

function fakeClient(role: PartyRole): FakeClient {
  const sent: Sent[] = [];
  return {
    role,
    sent,
    send: data => sent.push(structuredClone(data)),
    last: type => sent.findLast(message => message.t === type),
  };
}

const games: SquiggleGame[] = [];
afterEach(() => {
  for (const game of games.splice(0)) game.stop();
});

const NAMES = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'];

function setup(count = 4, settings: Partial<Settings> = { rounds: 1 }) {
  const onPlayersChanged = vi.fn();
  const game = new TestGame({ onPlayersChanged });
  games.push(game);
  const say = (client: PartyClient, message: Record<string, unknown>) =>
    game.handle(client, message);
  const host = fakeClient('host');
  game.connect(host);
  say(host, { t: 'hello', role: 'host' });
  const join = (name: string) => {
    const phone = fakeClient('player');
    game.connect(phone);
    say(phone, { t: 'join', name, avatar: '🦊' });
    return phone;
  };
  const phones = Array.from({ length: count }, (_, i) => join(NAMES[i] ?? `P${i}`));
  say(host, { t: 'settings', settings });
  const idOf = (client: FakeClient) => client.last('state')!.you.id as string;
  const state = () => host.last('state')!;
  const turn = () => game.match!.turn;
  const drawer = () => phones.find(p => idOf(p) === turn().drawer)!;
  const guessers = () => phones.filter(p => p !== drawer());
  const word = () => turn().entry.split('|')[0];
  /** Starts the match if need be, and has the drawer pick their first word. */
  const draw = () => {
    if (game.phase === 'lobby') say(host, { t: 'start' });
    say(drawer(), { t: 'pick', turn: turn().id, i: 0 });
    expect(game.phase).toBe('draw');
  };
  const guess = (phone: FakeClient, text: string) => {
    game.clock += 1000;
    say(phone, { t: 'guess', turn: turn().id, text });
  };
  const line = (phone: FakeClient, n = 0) =>
    say(phone, { t: 'line', id: turn().id, n, c: '#1b1d0e', w: 0, p: [1, 2, 30, 40] });
  const stepTo = (phase: string) => {
    for (let i = 0; i < 20 && game.phase !== phase; i += 1) game.step();
    expect(game.phase).toBe(phase);
  };
  return {
    game,
    host,
    phones,
    say,
    join,
    idOf,
    state,
    turn,
    drawer,
    guessers,
    word,
    draw,
    guess,
    line,
    stepTo,
    onPlayersChanged,
  };
}

describe('squiggle scoring', () => {
  it('pays less for each place, down to 50', () => {
    expect([0, 1, 2, 5, 9, 22].map(guessPoints)).toEqual([100, 90, 80, 50, 50, 50]);
  });

  it('pays the drawer by the share who got it', () => {
    expect(drawerPoints(0, 4)).toBe(0);
    expect(drawerPoints(2, 3)).toBe(67);
    expect(drawerPoints(4, 4)).toBe(100);
    expect(drawerPoints(0, 0)).toBe(0);
  });

  it('gives away up to two letters, and never more than a third', () => {
    expect(['ox', 'cat', 'snail', 'rocket', 'vending machine'].map(hintCount)).toEqual([
      0, 1, 1, 2, 2,
    ]);
  });
});

describe('squiggle game', () => {
  it('needs two players, and only the host or the VIP can start', () => {
    const { game, host, phones, say, join } = setup(1);
    say(host, { t: 'start' });
    expect(game.phase).toBe('lobby');
    say(join('Bo'), { t: 'start' });
    expect(game.phase).toBe('lobby');
    say(phones[0], { t: 'start' });
    expect(game.phase).toBe('pick');
  });

  it('checks settings, which only the host can change', () => {
    const { game, host, phones, say } = setup(3, {});
    say(phones[0], { t: 'settings', settings: { rounds: 3 } });
    expect(game.settings).toEqual({ rounds: 2, seconds: 60, level: 1 });
    say(host, { t: 'settings', settings: { rounds: 9, seconds: 61, level: 4 } });
    expect(game.settings).toEqual({ rounds: 2, seconds: 60, level: 1 });
    say(host, { t: 'settings', settings: { rounds: 3, seconds: 90, level: 0 } });
    expect(game.settings).toEqual({ rounds: 3, seconds: 90, level: 0 });
  });

  it('plays one round with more than 8 players, unless the host picks', () => {
    const { game, host, join, say } = setup(8, {});
    expect(game.settings.rounds).toBe(2);
    join('Nine');
    expect(game.settings.rounds).toBe(1);
    say(host, { t: 'settings', settings: { rounds: 2 } });
    join('Ten');
    expect(game.settings.rounds).toBe(2);
  });

  it('has everyone draw once a round, then shows the results', () => {
    const { game, phones, idOf, draw, turn, stepTo, line, drawer } = setup(3, { rounds: 2 });
    const drew: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      draw();
      line(drawer());
      drew.push(turn().drawer);
      stepTo('reveal');
      game.step();
    }
    const everyone = phones.map(idOf).sort();
    expect(drew.slice(0, 3).sort()).toEqual(everyone);
    expect(drew.slice(3).sort()).toEqual(everyone);
    expect(game.phase).toBe('results');
    expect(game.results!.drawings).toHaveLength(6);
  });

  it('gets harder each round on Rising', () => {
    const { game, host, say, stepTo, draw } = setup(2, { rounds: 3, level: 0 });
    say(host, { t: 'start' });
    for (let i = 0; i < 6; i += 1) {
      draw();
      stepTo('reveal');
      game.step();
    }
    expect(host.sent.filter(m => m.t === 'dealt').map(m => m.level)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('keeps the word to the drawer and whoever has got it, until the reveal', () => {
    const { game, host, say, draw, drawer, guessers, guess, turn, word, state, stepTo } = setup(4);
    say(host, { t: 'start' });
    expect(drawer().last('state')!.you.options).toHaveLength(3);
    for (const phone of guessers()) expect(phone.last('state')!.you.options).toBeUndefined();
    expect(JSON.stringify(state())).not.toContain('options');
    draw();
    const [ada, bo] = guessers();
    guess(ada, word());
    expect(drawer().last('state')!.you.word).toBe(word());
    expect(ada.last('state')!.you.word).toBe(word());
    for (const client of [host, bo]) {
      const last = client.last('state')!;
      expect(last.you?.word).toBeUndefined();
      expect(last.match.turn).toEqual({
        id: turn().id,
        drawer: turn().drawer,
        blanks: turn().blanks.join(''),
      });
    }
    // The room only sees that they got it.
    expect(host.last('log')!.entries).toEqual([{ pid: ada.last('state')!.you.id }]);
    stepTo('reveal');
    expect(state().match.turn.word).toBe(word());
    expect(game.phase).toBe('reveal');
  });

  it('picks for a drawer who takes too long, and lets nobody else pick', () => {
    const { game, host, say, guessers, turn } = setup(3);
    say(host, { t: 'start' });
    say(guessers()[0], { t: 'pick', turn: turn().id, i: 0 });
    expect(game.phase).toBe('pick');
    expect(game.wait).toBe(PICK_MS);
    game.step();
    expect(game.phase).toBe('draw');
    expect(turn().options).toContain(turn().entry);
  });

  it('sends the drawing to the big screen as it happens, and only from the drawer', () => {
    const { host, say, draw, drawer, guessers, line, turn } = setup(3);
    draw();
    line(guessers()[0]);
    expect(host.last('draw')).toBeUndefined();
    line(drawer());
    const { id } = turn();
    expect(host.last('draw')).toEqual({
      t: 'draw',
      id,
      n: 0,
      step: { k: 'line', c: '#1b1d0e', w: 0, p: [1, 2, 30, 40] },
    });
    say(drawer(), { t: 'more', id, n: 0, p: [50, 9999] });
    expect(host.last('draw')).toEqual({ t: 'draw', id, n: 0, more: [50, 719] });
    say(drawer(), { t: 'undo', id, n: 0 });
    expect(host.last('draw')).toEqual({ t: 'draw', id, undo: 0 });
    expect(guessers()[0].last('draw')).toBeUndefined();
  });

  it('logs every wrong guess, however close', () => {
    const { host, draw, turn, guessers, guess, drawer, word, game } = setup(3);
    draw();
    turn().entry = 'umbrella|brolly';
    const [ada] = guessers();
    guess(ada, '  <b>hat\n ');
    expect(host.last('log')!.entries).toEqual([{ pid: ada.last('state')!.you.id, text: '<b>hat' }]);
    guess(ada, 'umbrela');
    expect(host.last('log')!.entries[0].text).toBe('umbrela');
    expect(ada.last('said')).toEqual({ t: 'said', turn: turn().id, text: 'umbrela' });
    guess(drawer(), word());
    expect(turn().got.size).toBe(0);
    guess(ada, 'BROLLY');
    expect(turn().got.size).toBe(1);
    expect(game.phase).toBe('draw');
  });

  it('ends early once everyone has it, and the points land at the reveal', () => {
    const { game, draw, guessers, guess, word, state, drawer, idOf } = setup(4);
    draw();
    const [ada, bo, cy] = guessers();
    guess(ada, word());
    guess(bo, word());
    expect(state().players.every((p: Sent) => p.score === 0)).toBe(true);
    guess(cy, word());
    expect(game.wait).toBeLessThan(1000);
    game.step();
    expect(game.phase).toBe('reveal');
    const score = (phone: FakeClient) =>
      state().players.find((p: Sent) => p.id === idOf(phone)).score;
    expect([ada, bo, cy, drawer()].map(score)).toEqual([100, 90, 80, 100]);
  });

  it("doesn't wait for guessers who've gone", () => {
    const { game, draw, guessers, guess, word } = setup(3);
    draw();
    const [ada, bo] = guessers();
    guess(ada, word());
    game.disconnect(bo);
    game.step();
    expect(game.phase).toBe('reveal');
  });

  it('fills in letters at half time and three quarters', () => {
    const { game, draw, turn, state } = setup(3);
    draw();
    const word = 'rocket';
    // The timing was set for the word picked, so pin both.
    turn().entry = word;
    turn().blanks = [...word].map(() => BLANK);
    turn().hints = [game.clock + 30_000, game.clock + 45_000];
    game.step();
    const shown = () => [...(state().match.turn.blanks as string)].filter(c => c !== BLANK).length;
    while (game.phase === 'draw' && turn().hints.length) game.step();
    expect(shown()).toBe(2);
    [...(state().match.turn.blanks as string)].forEach(
      (c, i) => c !== BLANK && expect(c).toBe(word[i])
    );
    game.step();
    expect(game.phase).toBe('reveal');
  });

  it('gives a drawer who drops out 10 seconds, then another go at the end', () => {
    const { game, draw, drawer, turn, line, join, idOf, state } = setup(3);
    draw();
    const first = drawer();
    const id = turn().drawer;
    line(first);
    game.disconnect(first);
    expect(game.wait).toBe(DRAWER_GRACE_MS);
    game.step();
    expect(state().match.turn).toMatchObject({ dropped: true, got: 0 });
    expect(game.match!.drawings).toHaveLength(0);
    expect(game.match!.queue.at(-1)).toBe(id);
    game.step();
    expect(turn().drawer).not.toBe(id);
    // Late, but still in time to draw.
    const late = join('Late');
    expect(game.match!.queue).toContain(idOf(late));
  });

  it('puts a drawer who reloads back where they were, with their drawing', () => {
    const { game, draw, drawer, line, say, turn, word } = setup(3);
    draw();
    const phone = drawer();
    line(phone);
    const key = phone.last('you')!.pid;
    game.disconnect(phone);
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', role: 'player', pid: key });
    expect(again.last('state')!.you).toMatchObject({ id: turn().drawer, word: word() });
    expect(again.last('sketch')).toMatchObject({ id: turn().id, steps: [{ p: [1, 2, 30, 40] }] });
    expect(turn().awayAt).toBeNull();
  });

  it('puts a big screen that reloads back, with the drawing and the guesses', () => {
    const { game, draw, drawer, guessers, guess, line, say, turn } = setup(3);
    draw();
    line(drawer());
    guess(guessers()[0], 'zzz');
    const again = fakeClient('host');
    game.connect(again);
    say(again, { t: 'hello', role: 'host' });
    expect(again.last('sketch')!.id).toBe(turn().id);
    expect(again.last('log')).toMatchObject({ all: true, entries: [{ text: 'zzz' }] });
  });

  it('moves on when the drawer is kicked, and ends with one player left', () => {
    const { game, host, say, draw, turn } = setup(3);
    draw();
    const first = turn().drawer;
    say(host, { t: 'kick', pid: first });
    expect(game.phase).toBe('pick');
    expect(turn().drawer).not.toBe(first);
    say(host, { t: 'kick', pid: turn().drawer });
    expect(game.phase).toBe('results');
  });

  it('takes reactions only from those who know the word, and picks a favourite', () => {
    const { game, host, say, draw, drawer, guessers, guess, word, line, turn, stepTo } = setup(3);
    draw();
    line(drawer());
    const [ada] = guessers();
    const { id } = turn();
    say(ada, { t: 'react', e: 0 });
    say(drawer(), { t: 'react', e: 0 });
    expect(host.last('react')).toBeUndefined();
    guess(ada, word());
    say(ada, { t: 'react', e: 9 });
    say(ada, { t: 'react', e: 1 });
    expect(host.last('react')).toMatchObject({ e: 1 });
    stepTo('results');
    expect(game.results!.favourite).toBe(id);
  });

  it('shares a place between equal scores', () => {
    const { game, draw, drawer, line, guessers, guess, word, stepTo } = setup(2);
    draw();
    line(drawer());
    guess(guessers()[0], word());
    stepTo('results');
    expect(game.results!.ranking.map(r => [r.place, r.score])).toEqual([
      [1, 100],
      [1, 100],
    ]);
  });

  it("doesn't deal words a big screen remembers", () => {
    const { host, say } = setup(2);
    say(host, { t: 'seen', level: 'x', words: ['snail'] });
    say(host, { t: 'seen', level: 0, words: [1, 'snail', 'not a word'] });
    say(host, { t: 'start' });
    expect(host.last('dealt')!.words).not.toContain('snail');
  });

  it("never broadcasts a player's rejoin key", () => {
    const { host, phones, draw } = setup(3);
    draw();
    for (const phone of phones) {
      const key = phone.last('you')!.pid;
      for (const other of [host, ...phones.filter(p => p !== phone)]) {
        expect(JSON.stringify(other.sent)).not.toContain(key);
      }
    }
  });
});
