import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANNOUNCE_MS, EARLY_END_MS, GauntletGame, RANK_EVERY_MS } from './game';
import type { MinigameId } from './minigames';
import { levelForRound, LIVES, MINIGAME_IDS, threshold } from './minigames';
import { tutorialMs, tutorialSteps } from './tutorials';
import type { PartyClient } from '../party';
import type { PartyRole } from '../protocol';

/** Drives time by hand: scheduled steps run only when the test calls step(). */
class TestGame extends GauntletGame {
  protected override readonly stateGapMs = 0;
  pending?: () => void;
  pendingMs = 0;

  step(): void {
    const next = this.pending;
    this.pending = undefined;
    next?.();
  }

  protected override schedule(ms: number, fn: () => void): void {
    this.pending = fn;
    this.pendingMs = ms;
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

const games: GauntletGame[] = [];

afterEach(() => {
  for (const game of games.splice(0)) game.stop();
});

/**
 * A party with tutorials on, as they are at first. Every round plays tiles (higher is better), so
 * scores are easy to read.
 */
function setupWithTutorials(...orders: MinigameId[][]) {
  const onPlayersChanged = vi.fn();
  let shuffles = 0;
  const shuffle = () => [...(orders[shuffles++ % orders.length] ?? ['tiles'])];
  const game = new TestGame({ onPlayersChanged, shuffle });
  games.push(game);
  const say = (client: PartyClient, message: Record<string, unknown>) =>
    game.handle(client, message);
  const host = fakeClient('host');
  game.connect(host);
  say(host, { t: 'hello' });
  const join = (name: string) => {
    const phone = fakeClient('player');
    game.connect(phone);
    say(phone, { t: 'join', name });
    return phone;
  };
  const idOf = (client: FakeClient) => client.last('state')!.you.id as string;
  /** Starts the round's play phase after its intro. */
  const play = () => {
    expect(game.phase).toBe('intro');
    game.step();
    expect(game.phase).toBe('play');
  };
  const score = (client: FakeClient, value: number, final = true) =>
    say(client, { t: 'score', round: game.round!.n, value, final, live: value });
  return { game, host, say, join, idOf, play, score, onPlayersChanged };
}

/** The same with tutorials off, so every round starts at its intro whatever minigame it is. */
function setup(...orders: MinigameId[][]) {
  const party = setupWithTutorials(...orders);
  party.say(party.host, { t: 'tutorials', on: false });
  return party;
}

describe('gauntlet game', () => {
  it('runs the lobby: joining, the VIP, and who may start', () => {
    const { game, host, say, join, idOf, onPlayersChanged } = setup();
    const a = join('Ada');
    const b = join('Bo<b>');

    expect(game.playerCount).toBe(2);
    expect(onPlayersChanged).toHaveBeenCalledTimes(2);
    expect(host.last('state')!.players.map((p: Sent) => p.name)).toEqual(['Ada', 'Bob']);
    expect(host.last('state')!.vip).toBe(idOf(a));
    expect(a.last('you')!.pid).toMatch(/^[a-f0-9]{16}$/);

    say(b, { t: 'start' }); // only the VIP or the big screen can start
    expect(game.phase).toBe('lobby');
    say(a, { t: 'start' });
    expect(game.phase).toBe('intro');
    expect(host.last('state')!.round).toMatchObject({ n: 1, game: 'tiles', level: 0 });
    expect(host.last('state')!.players.every((p: Sent) => p.lives === LIVES)).toBe(true);
  });

  it('takes a life from everyone below the threshold, and only them', () => {
    const { game, host, say, join, idOf, play, score } = setup();
    const a = join('Ada');
    const b = join('Bo');
    const c = join('Cy');
    say(host, { t: 'start' });
    play();
    const bar = threshold('tiles', 0);
    score(a, bar + 5);
    score(b, bar); // exactly the bar is enough
    score(c, bar - 1);

    expect(host.last('progress')).toMatchObject({ id: idOf(c), live: bar - 1, final: true });
    expect(game.pendingMs).toBe(EARLY_END_MS); // everyone's done, so the round ends early
    game.step();

    const { results } = host.last('state')!;
    expect(game.phase).toBe('results');
    expect(results.threshold).toBe(bar);
    expect(results.rows.map((row: Sent) => [row.id, row.pass, row.lostLife, row.lives])).toEqual([
      [idOf(a), true, false, LIVES],
      [idOf(b), true, false, LIVES],
      [idOf(c), false, true, LIVES - 1],
    ]);
    game.step();
    expect(game.phase).toBe('intro');
    expect(game.round).toMatchObject({
      n: 2,
      level: levelForRound(2),
      threshold: threshold('tiles', levelForRound(2)),
    });
  });

  it('counts a missing score as a fail, and uses the last progress of a player who drops', () => {
    const { game, host, say, join, idOf, play, score } = setup();
    const a = join('Ada');
    const b = join('Bo');
    const c = join('Cy');
    say(host, { t: 'start' });
    play();
    score(a, 50, false); // still playing at the buzzer, but over the bar
    score(b, 3, false);
    game.disconnect(b);
    game.step(); // the buzzer

    const rows = host.last('state')!.results.rows as Sent[];
    expect(rows.map(row => [row.id, row.score, row.pass])).toEqual([
      [idOf(a), 50, true],
      [idOf(b), 3, false],
      [idOf(c), null, false],
    ]);
  });

  it('ignores scores out of phase, for old rounds, after a final, or that are not numbers', () => {
    const { game, host, say, join, play, score } = setup();
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    score(a, 99); // still the intro
    play();
    say(a, { t: 'score', round: 7, value: 99, final: true });
    say(a, { t: 'score', round: 1, value: 'lots', final: true });
    say(a, { t: 'score', round: 1, value: 1e9 }); // clamped to the most possible
    expect(game.round!.scores.values().next().value).toEqual({ value: 400, final: false });
    score(a, 30);
    score(a, 99);
    expect(game.round!.scores.values().next().value).toEqual({ value: 30, final: true });
  });

  it('eliminates at zero lives, and ends when one player is left', () => {
    const { game, host, say, join, idOf, play, score } = setup();
    const a = join('Ada');
    const b = join('Bo');
    say(host, { t: 'start' });
    for (let round = 0; round < LIVES; round += 1) {
      play();
      score(a, 100);
      score(b, 0);
      game.step(); // results
      game.step(); // next round, or the winner
    }
    const state = host.last('state')!;
    expect(game.phase).toBe('winner');
    expect(state.winner).toBe(idOf(a));
    expect(state.players.find((p: Sent) => p.id === idOf(b)).lives).toBe(0);

    say(b, { t: 'lobby' }); // not the VIP
    expect(game.phase).toBe('winner');
    say(a, { t: 'lobby' });
    expect(game.phase).toBe('lobby');
  });

  it('saves the best of the rest when everyone left would be knocked out at once', () => {
    const { game, host, say, join, idOf, play, score } = setup();
    const a = join('Ada');
    const b = join('Bo');
    const c = join('Cy');
    say(host, { t: 'start' });
    for (let round = 1; round < LIVES; round += 1) {
      play();
      score(a, 0);
      score(b, 0);
      score(c, 0);
      game.step();
      game.step();
    }
    play();
    score(a, 5);
    score(b, 5);
    score(c, 2);
    game.step();

    const rows = host.last('state')!.results.rows as Sent[];
    expect(rows.map(row => [row.id, row.saved, row.lives, row.eliminated])).toEqual([
      [idOf(a), true, 1, false],
      [idOf(b), true, 1, false],
      [idOf(c), false, 0, true],
    ]);
    game.step();
    expect(game.phase).toBe('intro'); // two still in, so it goes on
  });

  it('lets a solo player play until they are out', () => {
    const { game, host, say, join, play, score } = setup();
    const a = join('Ada');
    say(host, { t: 'start' });
    for (let round = 0; round < LIVES; round += 1) {
      play();
      score(a, 0);
      game.step();
      game.step();
    }
    expect(game.phase).toBe('winner');
    expect(game.winner).toBeNull();
  });

  it('lets players who are out keep playing, and gives one a life back for coming first', () => {
    const { game, host, say, join, idOf, play, score } = setup();
    const a = join('Ada');
    const b = join('Bo');
    const c = join('Cy');
    say(host, { t: 'start' });
    for (let round = 0; round < LIVES; round += 1) {
      play();
      score(a, 100);
      score(b, 100);
      score(c, 0);
      game.step();
      game.step();
    }
    expect(game.players.get(idOf(c))!.lives).toBe(0);
    expect(game.phase).toBe('intro'); // two still in

    // Out, but still playing: the round waits for their score too.
    play();
    score(a, 100);
    score(b, 50);
    expect(game.pendingMs).not.toBe(EARLY_END_MS);
    score(c, 60); // not first: still out
    expect(game.pendingMs).toBe(EARLY_END_MS);
    game.step();
    let rows = host.last('state')!.results.rows as Sent[];
    expect(rows.map(row => [row.id, row.ghost, row.revived, row.lostLife, row.lives])).toEqual([
      [idOf(a), false, false, false, LIVES],
      [idOf(c), true, false, false, 0],
      [idOf(b), false, false, false, LIVES],
    ]);
    game.step();

    // Tied for first: back in with one life.
    play();
    score(a, 120);
    score(b, 10);
    score(c, 120);
    game.step();
    rows = host.last('state')!.results.rows as Sent[];
    expect(rows.find(row => row.id === idOf(c))).toMatchObject({
      ghost: true,
      revived: true,
      eliminated: false,
      lives: 1,
    });
    expect(game.players.get(idOf(c))!.lives).toBe(1);
    game.step();
    expect(game.phase).toBe('intro');
  });

  it('lets the big screen kick a player in the lobby, connected or not, until they join again', () => {
    const { game, host, say, join, idOf } = setup();
    const a = join('Ada');
    const b = join('Bo');
    const key = b.last('you')!.pid as string;
    const id = idOf(b);
    say(a, { t: 'kick', pid: id }); // not even the VIP can
    expect(game.playerCount).toBe(2);
    say(host, { t: 'kick', pid: id });
    expect(b.last('kicked')).toBeDefined();
    expect(b.last('state')!.you).toBeFalsy();
    expect(game.playerCount).toBe(1);

    // Waking or reloading doesn't bring them back, but joining does.
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', pid: key, name: 'Bo' });
    expect(again.last('kicked')).toBeDefined();
    expect(game.playerCount).toBe(1);
    say(again, { t: 'join', name: 'Bo' });
    expect(game.playerCount).toBe(2);
    expect(again.last('you')!.pid).not.toBe(key);

    const away = idOf(again);
    game.disconnect(again);
    say(host, { t: 'kick', pid: away });
    expect(game.playerCount).toBe(1);

    say(host, { t: 'start' });
    say(host, { t: 'kick', pid: idOf(a) }); // only in the lobby
    expect(game.playerCount).toBe(1);
  });

  it('keeps players who join mid-match out until the next one, and rejoins phones by key', () => {
    const { game, host, say, join, idOf, play } = setup();
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    play();
    const late = join('Late');
    expect(late.last('state')!.players.find((p: Sent) => p.id === idOf(late))).toMatchObject({
      inMatch: false,
      lives: 0,
    });

    const key = a.last('you')!.pid as string;
    game.disconnect(a);
    expect(host.last('state')!.players[0].connected).toBe(false);
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', pid: key });
    expect(idOf(again)).toBe(idOf(a));
    expect(again.last('state')!.round.mine).toBeUndefined();
    expect(host.last('state')!.players[0]).toMatchObject({ connected: true, inMatch: true });
  });

  it('keeps players who left through the results, and drops them in the lobby after 90 s', () => {
    vi.useFakeTimers();
    try {
      const { game, host, say, join } = setup();
      join('Ada');
      const b = join('Bo');
      game.phase = 'winner';
      game.disconnect(b);
      vi.advanceTimersByTime(120_000);
      expect(game.players.size).toBe(2);
      say(host, { t: 'lobby' });
      vi.advanceTimersByTime(10_000);
      expect(game.players.size).toBe(1);

      const c = join('Cy');
      game.disconnect(c);
      vi.advanceTimersByTime(80_000);
      expect(game.players.size).toBe(2);
      vi.advanceTimersByTime(20_000);
      expect(game.players.size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('only lets the big screen send everyone back to the lobby mid-match', () => {
    const { game, host, say, join } = setup();
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    say(a, { t: 'lobby' });
    expect(game.phase).toBe('intro');
    say(host, { t: 'lobby' });
    expect(game.phase).toBe('lobby');
    expect(game.pending).toBeUndefined();
  });

  it('never deals the same minigame twice in a row across shuffles', () => {
    const { game, host, say, join, play, score } = setup(
      ['moles', 'tiles', 'candy', 'split', 'countdown'],
      ['countdown', 'split', 'candy', 'tiles', 'moles']
    );
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'tutorials', on: false });
    say(host, { t: 'start' });
    const dealt: string[] = [];
    for (let round = 0; round < 6; round += 1) {
      dealt.push(game.round!.game);
      play();
      score(a, 0);
      game.step();
      for (const player of game.players.values()) player.lives = LIVES;
      game.step();
    }
    // The second shuffle starts with countdown again, so it's moved to the back.
    expect(dealt).toEqual(['moles', 'tiles', 'candy', 'split', 'countdown', 'split']);
  });

  it("keeps each score's detail for the big screen and the results", () => {
    const { game, host, say, join, idOf, play } = setup(['split']);
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    play();
    const detail = { a: [10, 20], b: [500, 60], sneaky: 'no' };
    say(a, { t: 'score', round: 1, value: 3, final: false, detail });
    expect(host.last('progress')).toMatchObject({
      id: idOf(a),
      detail: { a: [10, 20], b: [110, 60] },
    });
    say(a, { t: 'score', round: 1, value: 2, final: true }); // no detail: the last one stands
    const seed = game.round!.seed;
    game.step();

    const row = (host.last('state')!.results.rows as Sent[]).find(r => r.id === idOf(a))!;
    expect(row.detail).toEqual({ a: [10, 20], b: [110, 60] });
    expect(host.last('state')!.results.seed).toBe(seed);
  });

  it('passes milestones to the big screen only, during play, and not too many', () => {
    const { game, host, say, join, idOf, play } = setup();
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    say(a, { t: 'event', round: 1, kind: 'streak', value: 10 }); // still the intro
    expect(host.last('event')).toBeUndefined();
    play();
    say(a, { t: 'event', round: 1, kind: 'hack' });
    say(a, { t: 'event', round: 2, kind: 'streak' });
    expect(host.last('event')).toBeUndefined();
    for (let index = 0; index < 20; index += 1) {
      say(a, { t: 'event', round: 1, kind: 'streak', value: 10.4 });
    }
    expect(host.sent.filter(m => m.t === 'event')).toHaveLength(8);
    expect(host.last('event')).toEqual({ t: 'event', id: idOf(a), kind: 'streak', value: 10 });
    expect(a.last('event')).toBeUndefined();
    expect(game.phase).toBe('play');
  });

  it('plays only the minigames the big screen picked, picked between matches', () => {
    const game = new TestGame({ shuffle: list => [...list] });
    games.push(game);
    const host = fakeClient('host');
    game.connect(host);
    game.handle(host, { t: 'hello' });
    const phone = fakeClient('player');
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });
    expect(host.last('state')!.games).toEqual([...MINIGAME_IDS]);

    game.handle(phone, { t: 'games', games: ['tiles'] }); // only the big screen picks
    game.handle(host, { t: 'games', games: ['nope'] });
    game.handle(host, { t: 'games', games: 'tiles' });
    expect(game.games).toEqual([...MINIGAME_IDS]);

    game.handle(host, { t: 'games', games: [] });
    expect(host.last('state')!.games).toEqual([]);
    game.handle(host, { t: 'start' }); // nothing to play
    game.handle(phone, { t: 'start' });
    expect(game.phase).toBe('lobby');

    game.handle(host, { t: 'games', games: ['moles', 'tiles', 'moles', 'nope'] });
    expect(game.games).toEqual(['tiles', 'moles']);
    expect(host.last('state')!.games).toEqual(['tiles', 'moles']);

    game.handle(host, { t: 'start' });
    expect(game.round!.game).toBe('tiles');
    game.handle(host, { t: 'games', games: ['candy'] }); // not mid-match
    expect(game.games).toEqual(['tiles', 'moles']);
  });

  it('shows a tutorial the first time a minigame comes up in the party', () => {
    const { game, host, say, join, play, score } = setupWithTutorials([
      'moles',
      'countdown',
      'moles',
    ]);
    const a = join('Ada');
    join('Bo');
    say(host, { t: 'start' });
    expect(game.phase).toBe('announce');
    expect(game.pendingMs).toBe(ANNOUNCE_MS);
    game.step();
    expect(game.phase).toBe('tutorial');
    const { round } = a.last('state')!;
    expect(round.tutorialAt).toEqual(expect.any(Number));
    const steps = tutorialSteps('moles');
    expect(game.pendingMs).toBe(tutorialMs(steps));
    score(a, 9); // nothing counts yet
    expect(game.round!.scores.size).toBe(0);

    game.step();
    play();
    expect(game.round!.endsAt - game.round!.startsAt).toBe(10_000);
    game.step(); // the buzzer
    game.step(); // another minigame, with its own tutorial
    expect(game.round).toMatchObject({ game: 'countdown', tutorialAt: expect.any(Number) });
    expect(game.phase).toBe('announce');
    game.step();
    expect(game.phase).toBe('tutorial');
    expect(game.pendingMs).toBe(tutorialMs(tutorialSteps('countdown')));
    game.step();
    play();
    game.step();
    game.step(); // moles again
    expect(game.round).toMatchObject({ game: 'moles', tutorialAt: null });
    expect(game.phase).toBe('intro');

    say(host, { t: 'lobby' });
    say(host, { t: 'start' }); // still taught in the next match
    expect(game.phase).toBe('intro');
  });

  it('shows the tutorial again if the match was stopped during it', () => {
    const { game, host, say, join } = setupWithTutorials(['moles']);
    join('Ada');
    say(host, { t: 'start' });
    game.step();
    expect(game.phase).toBe('tutorial');
    say(host, { t: 'lobby' });
    say(host, { t: 'start' });
    expect(game.phase).toBe('announce');
  });

  it('skips the tutorial once everyone playing votes to', () => {
    const { game, host, say, join, idOf, play } = setupWithTutorials(['moles']);
    const a = join('Ada');
    const b = join('Bo');
    say(host, { t: 'start' });
    const late = join('Cy'); // waiting for the next match, so has no vote
    say(a, { t: 'skip', round: 1, on: true }); // not before it starts
    game.step();
    expect(host.last('state')!.round.skips).toEqual([]);

    say(a, { t: 'skip', round: 1, on: true });
    expect(host.last('state')!.round.skips).toEqual([idOf(a)]);
    say(a, { t: 'skip', round: 1, on: false }); // changed their mind
    say(b, { t: 'skip', round: 1, on: true });
    say(late, { t: 'skip', round: 1, on: true });
    say(a, { t: 'skip', round: 2, on: true });
    say(a, { t: 'skip', round: 1, on: 'yes' });
    expect(host.last('state')!.round.skips).toEqual([idOf(b)]);
    expect(game.phase).toBe('tutorial');

    say(a, { t: 'skip', round: 1, on: true });
    play();
    say(host, { t: 'lobby' });
    say(host, { t: 'start' }); // skipping counts as having seen it
    expect(game.phase).toBe('intro');
  });

  it("doesn't wait for the skip vote of a player who leaves", () => {
    const { game, host, say, join } = setupWithTutorials(['moles']);
    const a = join('Ada');
    const b = join('Bo');
    say(host, { t: 'start' });
    game.step();
    say(a, { t: 'skip', round: 1, on: true });
    game.disconnect(b);
    expect(game.phase).toBe('intro');
  });

  it('plays the tutorial on when everyone has left', () => {
    const { game, host, say, join } = setupWithTutorials(['moles']);
    const a = join('Ada');
    say(host, { t: 'start' });
    game.step();
    game.disconnect(a);
    expect(game.phase).toBe('tutorial');
  });

  it('lets the big screen turn tutorials off, between matches', () => {
    const { game, host, say, join } = setupWithTutorials(['moles']);
    const a = join('Ada');
    expect(host.last('state')!.tutorials).toBe(true);
    say(a, { t: 'tutorials', on: false }); // only the big screen can
    say(host, { t: 'tutorials', on: 'no' });
    expect(game.tutorials).toBe(true);
    say(host, { t: 'tutorials', on: false });
    expect(a.last('state')!.tutorials).toBe(false);
    say(host, { t: 'start' });
    expect(game.phase).toBe('intro');
    say(host, { t: 'tutorials', on: true }); // not mid-match
    expect(game.tutorials).toBe(false);
  });

  it('tells each phone its running place in live-ranked minigames, a little at a time', () => {
    vi.useFakeTimers();
    try {
      const { game, join, play, score } = setup(['redlight', 'tiles']);
      const a = join('Ada');
      const b = join('Bo');
      const c = join('Cy');
      game.handle(a, { t: 'start' });
      play();
      score(a, 20, false);
      score(b, 45, false);
      // Sent together after a pause, not on every score.
      expect(a.last('rank')).toBeUndefined();
      vi.advanceTimersByTime(RANK_EVERY_MS);
      expect(a.last('rank')).toMatchObject({ round: 1, place: 2, of: 3 });
      expect(b.last('rank')).toMatchObject({ place: 1, of: 3 });
      // No score yet is last.
      expect(c.last('rank')).toMatchObject({ place: 3, of: 3 });

      score(c, 45, false);
      vi.advanceTimersByTime(RANK_EVERY_MS);
      // Ties share a place.
      expect(b.last('rank')).toMatchObject({ place: 1 });
      expect(c.last('rank')).toMatchObject({ place: 1 });
      expect(a.last('rank')).toMatchObject({ place: 3 });

      // Other minigames don't send places.
      score(a, 1);
      score(b, 1);
      score(c, 1);
      game.step();
      game.step();
      game.step();
      expect(game.round!.game).toBe('tiles');
      const sent = a.sent.length;
      score(a, 5, false);
      vi.advanceTimersByTime(RANK_EVERY_MS * 2);
      expect(a.sent.slice(sent).some(message => message.t === 'rank')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
