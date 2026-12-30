import { afterEach, describe, expect, it, vi } from 'vitest';
import { points } from './shared';
import { loadWobbleDictionary } from './dictionaryFile';
import { WobbleGame } from './game';
import type { Scoring } from './game';
import type { PartyClient } from '../party';
import type { PartyRole } from '../protocol';

/** Drives time by hand: scheduled steps run only when the test calls step(). */
class TestGame extends WobbleGame {
  protected override readonly stateGapMs = 0;
  private pending?: () => void;

  step(): void {
    const next = this.pending;
    this.pending = undefined;
    next?.();
  }

  protected override schedule(_ms: number, fn: () => void): void {
    this.pending = fn;
  }

  protected override cancelScheduled(): void {
    this.pending = undefined;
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

const dictionary = loadWobbleDictionary();
const games: WobbleGame[] = [];

afterEach(() => {
  for (const game of games.splice(0)) game.stop();
  vi.useRealTimers();
});

function setup(settings: Partial<{ scoring: Scoring }> = {}) {
  const onPlayersChanged = vi.fn();
  const game = new TestGame({ dictionary, onPlayersChanged });
  games.push(game);
  const say = (client: PartyClient, message: Record<string, unknown>) =>
    game.handle(client, message);
  const host = fakeClient('host');
  game.connect(host);
  say(host, { t: 'hello', role: 'host' });
  const a = fakeClient('player');
  const b = fakeClient('player');
  game.connect(a);
  game.connect(b);
  say(a, { t: 'hello' });
  say(a, { t: 'join', name: 'Ada', avatar: '🦊' });
  say(b, { t: 'join', name: 'Bo', avatar: '🐸' });
  say(host, { t: 'settings', settings: { size: 4, duration: 60, minLen: 3, ...settings } });
  const idOf = (client: FakeClient) => client.last('state')!.you.id as string;
  return { game, host, a, b, say, idOf, onPlayersChanged };
}

function wordsOnBoard(game: WobbleGame, count: number): [string, number[]][] {
  return [...game.round!.possible.entries()].filter(([word]) => word.length >= 3).slice(0, count);
}

describe('wobble game', () => {
  it('runs the lobby: joining, settings, the VIP and who may do what', () => {
    const { game, host, a, b, say, idOf, onPlayersChanged } = setup();
    const state = host.last('state')!;

    expect(state.players).toHaveLength(2);
    expect(state.settings.size).toBe(4);
    expect(game.playerCount).toBe(2);
    expect(onPlayersChanged).toHaveBeenCalledTimes(2);
    expect(a.last('state')!.vip).toBe(idOf(a));

    say(b, { t: 'settings', settings: { size: 9 } }); // players can't change settings
    expect(game.settings.size).toBe(4);
    say(host, { t: 'settings', settings: { size: 99, duration: 1, minLen: 0, scoring: 'nope' } });
    expect(game.settings).toEqual({ size: 10, duration: 10, minLen: 2, scoring: 'friendly' });
    say(host, { t: 'settings', settings: 'big' });
    expect(game.settings.size).toBe(10);

    say(b, { t: 'start' }); // only the VIP or the big screen can start
    expect(game.phase).toBe('lobby');
    say(host, { t: 'join', name: 'Screen' }); // the big screen isn't a player
    say(host, { t: 'nonsense' });
    say(host, { nonsense: true });
    expect(game.playerCount).toBe(2);
  });

  it('plays a full round: words, verdicts, the reveal order and scores', () => {
    const { game, host, a, b, say, idOf } = setup();
    say(a, { t: 'start' });
    expect(game.phase).toBe('countdown');
    expect(a.last('state')!.round.tiles).toBeNull(); // the board is hidden during the countdown

    game.step();
    expect(game.phase).toBe('playing');
    expect(a.last('state')!.round.tiles).toHaveLength(16);

    const [[w1, p1], [w2, p2]] = wordsOnBoard(game, 2);
    say(a, { t: 'word', seq: 1, path: p1 });
    expect(a.last('word')).toMatchObject({ seq: 1, result: 'ok', word: w1 });
    say(a, { t: 'word', seq: 2, path: p1 });
    expect(a.last('word')!.result).toBe('dupe');
    say(b, { t: 'word', seq: 1, path: p1 });
    expect(b.last('word')!.result).toBe('ok'); // two players may share a word
    say(b, { t: 'word', seq: 2, path: p2 });
    expect(b.last('word')!.result).toBe('ok');
    say(a, { t: 'word', seq: 3, path: [0, 2] });
    expect(a.last('word')!.result).toBe('bad');
    // Two dice are too short for a word, unless one is Qu. There's only one of those.
    const pair = game.round!.tiles.slice(0, 2).includes('QU') ? [2, 3] : [0, 1];
    say(a, { t: 'word', seq: 4, path: pair });
    expect(a.last('word')!.result).toBe('short');
    expect(host.last('found')!.count).toBe(2);
    expect(b.last('found')).toBeUndefined(); // phones don't show it

    game.step(); // time's up
    expect(game.phase).toBe('timesup');
    game.step(); // the reveal begins
    expect(game.phase).toBe('reveal');
    const steps = game.reveal!.steps;
    const lengths = steps.flatMap(step => (step.kind === 'word' ? [step.len] : []));
    expect(lengths).toEqual([...lengths].sort((x, y) => x - y)); // shortest first
    expect(steps[0].kind).toBe('group');

    for (let guard = 0; game.phase === 'reveal' && guard < 100; guard += 1) game.step();
    expect(game.phase).toBe('results');
    const results = host.last('state')!.results;
    const score = (id: string): number => results.standings.find((s: Sent) => s.id === id).score;
    expect(score(idOf(a))).toBe(points(w1.length));
    expect(score(idOf(b))).toBe(points(w1.length) + points(w2.length));
    expect(results.standings[0].id).toBe(idOf(b));
    expect(results.found).toBe(2);
    expect(results.longest.word).toBe(w1.length > w2.length ? w1 : w2);
    expect(game.players.get(idOf(b))!.wins).toBe(1);

    say(a, { t: 'start' }); // play again straight from the results
    expect(game.phase).toBe('countdown');
  });

  it('lets only the big screen stop a match, and the VIP leave the results', () => {
    const { game, host, a, b, say } = setup();
    const phases = ['countdown', 'playing', 'timesup', 'reveal'];
    for (const phase of phases) {
      say(host, { t: 'start' });
      while (game.phase !== phase) game.step();
      say(a, { t: 'lobby' });
      expect(game.phase).toBe(phase);
      say(host, { t: 'lobby' });
      expect(game.phase).toBe('lobby');
    }
    say(host, { t: 'start' });
    while (game.phase !== 'reveal') game.step();
    say(host, { t: 'reveal', action: 'skip' });
    expect(game.phase).toBe('results');
    say(b, { t: 'lobby' }); // not the VIP
    expect(game.phase).toBe('results');
    say(a, { t: 'lobby' });
    expect(game.phase).toBe('lobby');
  });

  const scoringCases: [Scoring, (p1: number) => number, (p1: number, p2: number) => number][] = [
    ['classic', () => 0, (_p1, p2) => p2],
    ['bonus', p1 => p1, (p1, p2) => p1 + p2 * 2],
  ];
  it.each(scoringCases)(
    'scores shared and solo words under %s rules',
    (scoring, expectA, expectB) => {
      const { game, host, a, b, say, idOf } = setup({ scoring });
      say(host, { t: 'start' });
      game.step();
      const [[w1, p1], [w2, p2]] = wordsOnBoard(game, 2);
      say(a, { t: 'word', seq: 1, path: p1 });
      say(b, { t: 'word', seq: 1, path: p1 });
      say(b, { t: 'word', seq: 2, path: p2 });
      game.step();
      game.step();
      say(host, { t: 'reveal', action: 'skip' });

      const { standings } = host.last('state')!.results;
      const score = (id: string): number => standings.find((s: Sent) => s.id === id).score;
      expect(score(idOf(a))).toBe(expectA(points(w1.length)));
      expect(score(idOf(b))).toBe(expectB(points(w1.length), points(w2.length)));
    }
  );

  it('lets the big screen pause, resume and speed up the reveal', () => {
    const { game, host, a, say } = setup();
    say(host, { t: 'start' });
    game.step();
    const [[, p1]] = wordsOnBoard(game, 1);
    say(a, { t: 'word', seq: 1, path: p1 });
    say(host, { t: 'end' });
    game.step();
    expect(game.phase).toBe('reveal');

    say(a, { t: 'reveal', action: 'pause' }); // players can't
    expect(game.reveal!.paused).toBe(false);
    say(host, { t: 'reveal', action: 'pause' });
    expect(host.last('revealCtl')).toMatchObject({ paused: true, speed: 1 });
    game.step(); // nothing is scheduled while paused
    expect(game.reveal!.index).toBe(-1);
    say(host, { t: 'reveal', action: 'resume' });
    game.step();
    expect(host.last('reveal')!.step.kind).toBe('group');
    say(host, { t: 'reveal', action: 'speed', speed: 4 });
    expect(game.reveal!.speed).toBe(4);
    say(host, { t: 'reveal', action: 'speed', speed: 3 });
    expect(game.reveal!.speed).toBe(1);
  });

  it('counts words in flight at the buzzer, but not later ones', () => {
    const { game, host, a, say } = setup();
    say(host, { t: 'start' });
    game.step();
    const [[, p1], [, p2]] = wordsOnBoard(game, 2);
    say(host, { t: 'end' });
    expect(game.phase).toBe('timesup');
    say(a, { t: 'word', seq: 1, path: p1 });
    expect(a.last('word')!.result).toBe('ok');
    game.round!.endsAt -= 5000;
    say(a, { t: 'word', seq: 2, path: p2 });
    expect(a.last('word')!.result).toBe('late');
  });

  it('rejects words that aren’t in the dictionary', () => {
    const { game, host, a, say } = setup();
    say(host, { t: 'start' });
    game.step();
    game.round!.tiles = [...'XZXZXZXZXZXZXZXZ'];
    say(a, { t: 'word', seq: 1, path: [0, 1, 2] });
    expect(a.last('word')).toMatchObject({ result: 'invalid', word: 'xzx' });
  });

  it('keeps a reconnecting phone’s player and words', () => {
    const { game, a, say, idOf } = setup();
    say(a, { t: 'start' });
    game.step();
    const [[w1, p1]] = wordsOnBoard(game, 1);
    say(a, { t: 'word', seq: 1, path: p1 });
    const id = idOf(a);
    const key = a.last('you')!.pid as string;
    expect(key).not.toBe(id); // the rejoin key is private; ids are shown to everyone

    game.disconnect(a);
    expect(game.players.get(id)!.connected).toBe(false);
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', pid: key, name: 'Ada', avatar: '🦊' });

    const state = again.last('state')!;
    expect(state.you.id).toBe(id);
    expect(state.myWords).toEqual([w1]);
    expect(game.players.size).toBe(2);
  });

  it('doesn’t let a phone take over another player with their public id', () => {
    const { game, a, say, idOf } = setup();
    const thief = fakeClient('player');
    game.connect(thief);
    say(thief, { t: 'hello', pid: idOf(a) });

    expect(thief.last('you')).toBeUndefined();
    expect(thief.last('state')!.you).toBeUndefined();
  });

  it('re-creates a phone it remembers from an earlier game', () => {
    const game = new WobbleGame({ dictionary });
    games.push(game);
    const client = fakeClient('player');
    game.connect(client);
    game.handle(client, { t: 'hello', pid: 'abc123def456', name: 'Cy', avatar: '🐙' });

    expect(client.last('you')!.pid).toBe('abc123def456');
    expect(client.last('state')!.you.name).toBe('Cy');
  });

  it('lets a player change their name and avatar', () => {
    const { a, say } = setup();
    say(a, { t: 'join', name: '  Ada L<script>  ', avatar: '🐙' });
    expect(a.last('you')).toMatchObject({ name: 'Ada Lscript', avatar: '🐙' });
    say(a, { t: 'join', name: '', avatar: 'nope' });
    expect(a.last('you')).toMatchObject({ name: 'Mystery guest', avatar: '🐙' });
  });

  it('lets the big screen remove a player', () => {
    const { game, host, b, say, idOf, onPlayersChanged } = setup();
    say(host, { t: 'kick', pid: idOf(b) });

    expect(b.last('kicked')).toBeDefined();
    expect(game.players.size).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledTimes(3);
  });

  it('keeps a kicked player out until they join again', () => {
    const { game, host, b, say, idOf } = setup();
    const hello = { t: 'hello', pid: b.last('you')!.pid, name: 'Bo' };
    say(host, { t: 'kick', pid: idOf(b) });
    say(b, hello);
    expect(game.players.size).toBe(1);
    say(b, { t: 'join', name: 'Bo' });
    expect(game.players.size).toBe(2);
  });

  it('drops players who left the lobby a while ago', () => {
    vi.useFakeTimers();
    const { game, a, onPlayersChanged } = setup();
    game.disconnect(a);
    vi.advanceTimersByTime(60_000);
    expect(game.players.size).toBe(2);

    vi.advanceTimersByTime(60_000);
    expect(game.players.size).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledTimes(3);
  });

  it('doesn’t start a round with nobody connected', () => {
    const game = new TestGame({ dictionary });
    games.push(game);
    const host = fakeClient('host');
    game.connect(host);
    game.handle(host, { t: 'start' });
    expect(game.phase).toBe('lobby');
  });

  it('runs on real timers until stopped', () => {
    vi.useFakeTimers();
    const game = new WobbleGame({ dictionary });
    games.push(game);
    const host = fakeClient('host');
    const phone = fakeClient('player');
    game.connect(host);
    game.connect(phone);
    game.handle(host, { t: 'hello' });
    game.handle(phone, { t: 'join', name: 'Di' });
    game.handle(host, { t: 'settings', settings: { duration: 10 } });
    game.handle(host, { t: 'start' });

    vi.advanceTimersByTime(3000);
    expect(game.phase).toBe('playing');
    vi.advanceTimersByTime(10_000);
    expect(game.phase).toBe('timesup');
    vi.advanceTimersByTime(3000);
    expect(game.phase).toBe('reveal');
    vi.advanceTimersByTime(2000);
    expect(game.phase).toBe('results'); // nothing was found, so there's nothing to reveal

    game.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
